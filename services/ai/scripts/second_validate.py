from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Optional

from pika.channel import Channel
from pika.spec import BasicProperties
from pydantic import ValidationError

from ..config import AIConfig
from ..criteria import (
    build_second_validate_questions,
    build_second_validate_state,
    check_date_recency,
    evaluate_second_validate_gate,
    extract_second_validate_priority,
)
from ..decision import DecisionAPIError, DecisionClient
from ..harness import AgyHarnessError, OsintHarness
from ..schemas import (
    CoreReportPayload,
    FirstValidateScores,
    FirstValidationSummary,
    OsintMetadata,
    PostPayload,
    SecondValidateResult,
    ValidationsEnvelope,
)
from ..storage import StoredPostRecord, ValidationRepository

logger = logging.getLogger(__name__)

_DEFAULT_CONFIG: Optional[AIConfig] = None
_DEFAULT_REPO: Optional[ValidationRepository] = None
_DEFAULT_HARNESS: Optional[OsintHarness] = None
_DEFAULT_CLIENT: Optional[DecisionClient] = None


def _get_defaults() -> tuple[AIConfig, ValidationRepository, OsintHarness, DecisionClient]:
    global _DEFAULT_CONFIG, _DEFAULT_REPO, _DEFAULT_HARNESS, _DEFAULT_CLIENT
    if _DEFAULT_CONFIG is None:
        _DEFAULT_CONFIG = AIConfig.from_env()
    if _DEFAULT_REPO is None:
        _DEFAULT_REPO = ValidationRepository.from_config(_DEFAULT_CONFIG.storage)
    if _DEFAULT_HARNESS is None:
        _DEFAULT_HARNESS = OsintHarness(
            config=_DEFAULT_CONFIG.agy,
            max_incident_age_days=_DEFAULT_CONFIG.first_validate.max_incident_age_days,
        )
    if _DEFAULT_CLIENT is None:
        _DEFAULT_CLIENT = DecisionClient(config=_DEFAULT_CONFIG.decision)
    return _DEFAULT_CONFIG, _DEFAULT_REPO, _DEFAULT_HARNESS, _DEFAULT_CLIENT


@dataclass(frozen=True)
class SecondValidateOutcome:
    ack: bool
    requeue: bool = False
    forwarded_payload: Optional[dict[str, Any]] = None
    core_payload: Optional[CoreReportPayload] = None
    result: Optional[SecondValidateResult] = None
    skipped_reason: Optional[str] = None


def _resolve_first_validation(
    post: PostPayload,
    existing_record: Optional[StoredPostRecord],
) -> Optional[FirstValidationSummary]:
    """Extract 2A `FirstValidationSummary` from post.validations, legacy metadata, or SQLite."""
    candidates: list[Any] = []
    if isinstance(post.validations, dict) and "first" in post.validations:
        candidates.append(post.validations["first"])
    if isinstance(post.metadata, dict) and "first_validate" in post.metadata:
        candidates.append(post.metadata["first_validate"])

    for raw in candidates:
        if raw is None:
            continue
        try:
            return FirstValidationSummary.model_validate(raw)
        except ValidationError:
            continue

    if existing_record is not None and existing_record.stage == "first_validate":
        stored_validations = (
            existing_record.payload.get("validations")
            if isinstance(existing_record.payload, dict)
            else None
        )
        if isinstance(stored_validations, dict) and "first" in stored_validations:
            try:
                return FirstValidationSummary.model_validate(stored_validations["first"])
            except ValidationError:
                pass
        try:
            scores = FirstValidateScores.model_validate(existing_record.scores or {})
        except ValidationError:
            scores = FirstValidateScores()
        return FirstValidationSummary(
            matched=(existing_record.status == "matched"),
            reason=existing_record.reason,
            evaluated_caption=bool(scores.caption_actionable is not None),
            evaluated_thumbnail=bool(scores.thumbnail_actionable is not None),
            scores=scores,
        )

    return None


def _clean_post_for_core(post: PostPayload) -> dict[str, Any]:
    """Serialize `PostPayload` for Core `post` key without duplicating `validations`."""
    post_dict = post.model_dump(exclude={"validations"})
    metadata = post_dict.get("metadata")
    if isinstance(metadata, dict) and "first_validate" in metadata:
        cleaned_meta = dict(metadata)
        cleaned_meta.pop("first_validate", None)
        post_dict["metadata"] = cleaned_meta or None
    return post_dict


def process_second_validate(
    raw_body: bytes | str | dict[str, Any],
    *,
    config: AIConfig,
    repo: ValidationRepository,
    osint_harness: OsintHarness,
    decision_client: DecisionClient,
    now: Optional[datetime] = None,
) -> SecondValidateOutcome:
    """Pilar 2B Second Validate workflow: Harness (agy) -> Decision (Jev 1.14) -> Gate -> Core."""
    try:
        if isinstance(raw_body, (bytes, bytearray)):
            raw_dict = json.loads(raw_body.decode("utf-8"))
        elif isinstance(raw_body, str):
            raw_dict = json.loads(raw_body)
        elif isinstance(raw_body, dict):
            raw_dict = dict(raw_body)
        else:
            logger.warning("Skipping unsupported payload type: %s", type(raw_body).__name__)
            return SecondValidateOutcome(ack=True, skipped_reason="malformed_json")
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        logger.warning("Skipping malformed JSON payload: %s", exc)
        return SecondValidateOutcome(ack=True, skipped_reason="malformed_json")

    if not isinstance(raw_dict, dict):
        logger.warning("Skipping non-object JSON payload: %s", type(raw_dict).__name__)
        return SecondValidateOutcome(ack=True, skipped_reason="malformed_json")

    try:
        post = PostPayload.model_validate(raw_dict)
    except ValidationError as exc:
        logger.warning("Skipping invalid PostPayload: %s", exc)
        return SecondValidateOutcome(ack=True, skipped_reason="invalid_payload")

    url = (post.url or "").strip()
    if not url:
        logger.warning("Skipping post with missing/empty url")
        return SecondValidateOutcome(ack=True, skipped_reason="missing_url")

    post.url = url
    source = (post.source or "").strip() or "unknown"
    post.source = source

    existing = repo.get_by_url(url)
    if existing is not None and existing.stage == "second_validate":
        logger.info(
            "Skipping already-validated 2B post url=%s (status=%s)",
            url,
            existing.status,
        )
        return SecondValidateOutcome(ack=True, skipped_reason="duplicate")

    max_age_days = config.first_validate.max_incident_age_days
    taken_ok, taken_age_reason, _ = check_date_recency(
        post.taken_at,
        max_age_days=max_age_days,
        now=now,
        require_date=False,
        label="post taken_at",
    )
    if not taken_ok:
        reject_reason = f"Rejected: {taken_age_reason}"
        logger.info(
            "Rejecting outdated post in 2B before OSINT url=%s (%s)",
            url,
            reject_reason,
        )
        repo.update_second_validate(
            url,
            status="reject",
            scores_or_result={
                "post_url": url,
                "source": source,
                "taken_at": post.taken_at,
                "is_recent_incident": False,
                "publishing_decision": "reject",
                "decision_reason": reject_reason,
            },
            payload=post.to_crawler_dict(),
            reason=reject_reason,
            source=source,
            thumbnail_bob=post.thumbnail_bob,
        )
        return SecondValidateOutcome(ack=True, skipped_reason="outdated")

    first_validation = _resolve_first_validation(post, existing)

    t0 = time.monotonic()
    try:
        harness_out = osint_harness.extract(post)
    except AgyHarnessError as exc:
        logger.error("OSINT harness failed for %s: %s", url, exc)
        return SecondValidateOutcome(ack=False, requeue=True)

    extraction = harness_out.extraction

    # Stage 2: Decision Model (Jev 1.14) computes priority_score from Harness output
    state = build_second_validate_state(
        extraction,
        post,
        pilot_region=config.first_validate.pilot_region,
    )
    questions = build_second_validate_questions(
        pilot_region=config.first_validate.pilot_region,
    )

    try:
        decision_response = decision_client.evaluate(
            state=state,
            questions=questions,
        )
    except DecisionAPIError as exc:
        logger.error(
            "Decision API error for %s (transient=%s): %s",
            url,
            exc.transient,
            exc,
        )
        return SecondValidateOutcome(ack=False, requeue=exc.transient)

    priority_breakdown = extract_second_validate_priority(decision_response)
    publishing_decision, decision_reason = evaluate_second_validate_gate(
        extraction,
        priority_breakdown,
        max_age_days=max_age_days,
        now=now,
        taken_at=post.taken_at,
    )

    total_duration = round(time.monotonic() - t0, 3)

    extraction_data = extraction.model_dump()
    date_ok, _, _ = check_date_recency(
        extraction.date,
        max_age_days=max_age_days,
        now=now,
        require_date=True,
        label="incident date",
    )
    if not date_ok:
        extraction_data["is_recent_incident"] = False

    second_result = SecondValidateResult(
        **extraction_data,
        post_url=url,
        source=source,
        priority_score=priority_breakdown.priority_score,
        priority_breakdown=priority_breakdown,
        publishing_decision=publishing_decision,
        decision_reason=decision_reason,
    )

    osint_meta = OsintMetadata(
        model=harness_out.metadata.model,
        agent=harness_out.metadata.agent,
        decision_model=decision_response.model or config.decision.model,
        executed_at=harness_out.metadata.executed_at,
        duration_seconds=total_duration,
        images_inspected=harness_out.metadata.images_inspected,
        comments_inspected=harness_out.metadata.comments_inspected,
    )

    core_payload = CoreReportPayload(
        post=_clean_post_for_core(post),
        validations=ValidationsEnvelope(
            first=first_validation,
            second=second_result,
        ),
        osint=osint_meta,
    )
    core_dict = core_payload.model_dump()

    repo.update_second_validate(
        url,
        status=publishing_decision,
        scores_or_result=second_result.model_dump(),
        payload=core_dict,
        reason=decision_reason,
        source=source,
        thumbnail_bob=post.thumbnail_bob,
    )

    return SecondValidateOutcome(
        ack=True,
        forwarded_payload=core_dict,
        core_payload=core_payload,
        result=second_result,
    )


def callback(
    ch: Channel,
    method,
    properties: BasicProperties,
    body: bytes,
    *,
    config: Optional[AIConfig] = None,
    repo: Optional[ValidationRepository] = None,
    osint_harness: Optional[OsintHarness] = None,
    decision_client: Optional[DecisionClient] = None,
) -> None:
    if config is None or repo is None or osint_harness is None or decision_client is None:
        default_cfg, default_repo, default_harness, default_client = _get_defaults()
        config = config or default_cfg
        repo = repo or default_repo
        osint_harness = osint_harness or default_harness
        decision_client = decision_client or default_client

    outcome = process_second_validate(
        body,
        config=config,
        repo=repo,
        osint_harness=osint_harness,
        decision_client=decision_client,
    )

    if outcome.forwarded_payload is not None:
        ch.exchange_declare(
            exchange=config.rabbitmq.core_exchange,
            exchange_type="direct",
            durable=True,
        )
        ch.basic_publish(
            exchange=config.rabbitmq.core_exchange,
            routing_key=config.rabbitmq.core_report_routing_key,
            body=json.dumps(outcome.forwarded_payload),
        )
        logger.info(
            "Published CoreReportPayload for url=%s decision=%s to %s/%s",
            outcome.result.post_url if outcome.result else "unknown",
            outcome.result.publishing_decision if outcome.result else "unknown",
            config.rabbitmq.core_exchange,
            config.rabbitmq.core_report_routing_key,
        )

    if outcome.ack:
        ch.basic_ack(method.delivery_tag)
    else:
        ch.basic_nack(method.delivery_tag, requeue=outcome.requeue)
