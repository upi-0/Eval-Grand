from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any, Optional

from pika.channel import Channel
from pika.spec import BasicProperties
from pydantic import ValidationError

from ..config import AIConfig
from ..criteria import (
    build_authority_audit_questions,
    build_authority_audit_state,
    evaluate_authority_audit,
)
from ..decision import DecisionAPIError, DecisionClient
from ..schemas import AuditAuthorityMessageRequest, AuditAuthorityMessageResult

logger = logging.getLogger(__name__)

_DEFAULT_CONFIG: Optional[AIConfig] = None
_DEFAULT_CLIENT: Optional[DecisionClient] = None


def _get_defaults() -> tuple[AIConfig, DecisionClient]:
    global _DEFAULT_CONFIG, _DEFAULT_CLIENT
    if _DEFAULT_CONFIG is None:
        _DEFAULT_CONFIG = AIConfig.from_env()
    if _DEFAULT_CLIENT is None:
        _DEFAULT_CLIENT = DecisionClient(config=_DEFAULT_CONFIG.decision)
    return _DEFAULT_CONFIG, _DEFAULT_CLIENT


@dataclass(frozen=True)
class AuditAuthorityOutcome:
    ack: bool
    requeue: bool = False
    result: Optional[AuditAuthorityMessageResult] = None
    skipped_reason: Optional[str] = None


def process_audit_authority_message(
    raw_body: bytes | str | dict[str, Any],
    *,
    config: AIConfig,
    decision_client: DecisionClient,
) -> AuditAuthorityOutcome:
    """Evaluate an OPD/authority official response using Jev 1.14."""
    try:
        if isinstance(raw_body, (bytes, bytearray)):
            raw_dict = json.loads(raw_body.decode("utf-8"))
        elif isinstance(raw_body, str):
            raw_dict = json.loads(raw_body)
        elif isinstance(raw_body, dict):
            raw_dict = dict(raw_body)
        else:
            logger.warning(
                "[audit_authority_message] Skipping unsupported payload type: %s",
                type(raw_body).__name__,
            )
            return AuditAuthorityOutcome(ack=True, skipped_reason="malformed_json")
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        logger.warning("[audit_authority_message] Skipping malformed JSON: %s", exc)
        return AuditAuthorityOutcome(ack=True, skipped_reason="malformed_json")

    if not isinstance(raw_dict, dict):
        logger.warning(
            "[audit_authority_message] Skipping non-object JSON: %s",
            type(raw_dict).__name__,
        )
        return AuditAuthorityOutcome(ack=True, skipped_reason="malformed_json")

    try:
        req = AuditAuthorityMessageRequest.model_validate(raw_dict)
    except ValidationError as exc:
        logger.warning("[audit_authority_message] Skipping invalid request: %s", exc)
        return AuditAuthorityOutcome(ack=True, skipped_reason="invalid_payload")

    state = build_authority_audit_state(req)
    questions = build_authority_audit_questions(sensitivity_tier=req.sensitivity_tier)

    try:
        decision_response = decision_client.evaluate(
            state=state,
            questions=questions,
        )
    except DecisionAPIError as exc:
        logger.error(
            "[audit_authority_message] Decision API error for response_id=%s (transient=%s): %s",
            req.response_id,
            exc.transient,
            exc,
        )
        if exc.transient:
            return AuditAuthorityOutcome(ack=False, requeue=True)
        failed_result = AuditAuthorityMessageResult(
            response_id=req.response_id,
            report_id=req.report_id,
            authority_id=req.authority_id,
            requested_resolution=req.requested_resolution,
            audit_status="failed",
            audit_is_substantive=None,
            audit_label=None,
            audit_missing_elements=[],
            audit_explanation=f"Audit AI gagal diproses: {exc}",
            audit_model=config.decision.model,
            scores={},
        )
        return AuditAuthorityOutcome(ack=True, result=failed_result)

    is_substantive, label, missing, explanation, scores = evaluate_authority_audit(
        req, decision_response
    )

    result = AuditAuthorityMessageResult(
        response_id=req.response_id,
        report_id=req.report_id,
        authority_id=req.authority_id,
        requested_resolution=req.requested_resolution,
        audit_status="completed",
        audit_is_substantive=is_substantive,
        audit_label=label,
        audit_missing_elements=missing,
        audit_explanation=explanation,
        audit_model=decision_response.model or config.decision.model,
        scores=scores,
    )
    return AuditAuthorityOutcome(ack=True, result=result)


def callback(
    ch: Channel,
    method,
    properties: BasicProperties,
    body: bytes,
    *,
    config: Optional[AIConfig] = None,
    decision_client: Optional[DecisionClient] = None,
) -> None:
    if config is None or decision_client is None:
        default_cfg, default_client = _get_defaults()
        config = config or default_cfg
        decision_client = decision_client or default_client

    outcome = process_audit_authority_message(
        body,
        config=config,
        decision_client=decision_client,
    )

    if outcome.result is not None:
        ch.exchange_declare(
            exchange=config.rabbitmq.core_exchange,
            exchange_type="direct",
            durable=True,
        )
        ch.basic_publish(
            exchange=config.rabbitmq.core_exchange,
            routing_key=config.rabbitmq.core_audit_result_routing_key,
            body=outcome.result.model_dump_json(),
        )
        logger.info(
            "[audit_authority_message] Published audit result response_id=%s status=%s substantive=%s to %s/%s",
            outcome.result.response_id,
            outcome.result.audit_status,
            outcome.result.audit_is_substantive,
            config.rabbitmq.core_exchange,
            config.rabbitmq.core_audit_result_routing_key,
        )

    if outcome.ack:
        ch.basic_ack(method.delivery_tag)
    else:
        ch.basic_nack(method.delivery_tag, requeue=outcome.requeue)
