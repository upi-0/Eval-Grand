from __future__ import annotations

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Optional

from pika.channel import Channel
from pika.spec import BasicProperties

from ..config import AIConfig
from ..criteria import (
    build_first_validate_questions,
    build_first_validate_state,
    check_date_recency,
    evaluate_first_validate_gate,
    extract_first_validate_scores,
)
from ..decision import DecisionAPIError, DecisionClient
from ..media import (
    MediaDownloadError,
    PreparedThumbnail,
    fetch_and_prepare_jev_image,
    upload_thumbnail_to_bob,
)
from ..schemas import FirstValidateResult, FirstValidationSummary, PostPayload
from ..storage import ValidationRepository

logger = logging.getLogger(__name__)

_THUMBNAIL_ASSET_KEY = "thumb_01"

_DEFAULT_CONFIG: Optional[AIConfig] = None
_DEFAULT_REPO: Optional[ValidationRepository] = None
_DEFAULT_CLIENT: Optional[DecisionClient] = None


def _get_defaults() -> tuple[AIConfig, ValidationRepository, DecisionClient]:
    global _DEFAULT_CONFIG, _DEFAULT_REPO, _DEFAULT_CLIENT
    if _DEFAULT_CONFIG is None:
        _DEFAULT_CONFIG = AIConfig.from_env()
    if _DEFAULT_REPO is None:
        _DEFAULT_REPO = ValidationRepository.from_config(_DEFAULT_CONFIG.storage)
    if _DEFAULT_CLIENT is None:
        _DEFAULT_CLIENT = DecisionClient(config=_DEFAULT_CONFIG.decision)
    return _DEFAULT_CONFIG, _DEFAULT_REPO, _DEFAULT_CLIENT


@dataclass(frozen=True)
class HandlerOutcome:
    ack: bool
    requeue: bool = False
    forwarded_payload: Optional[dict[str, Any]] = None
    result: Optional[FirstValidateResult] = None
    skipped_reason: Optional[str] = None


def _resolve_thumbnail_ref(post: PostPayload) -> str:
    direct = (post.thumbnail_bob or "").strip()
    if direct:
        return direct
    metadata = post.metadata or {}
    meta_thumb = metadata.get("thumbnail_url")
    if isinstance(meta_thumb, str):
        return meta_thumb.strip()
    return ""


def _build_thumbnail_assets(
    prepared_thumb: Optional[PreparedThumbnail],
    *,
    decision_client: DecisionClient,
) -> Optional[dict[str, Any]]:
    if prepared_thumb is None:
        return None
    endpoint = ""
    if hasattr(decision_client, "_resolve_endpoint"):
        endpoint = decision_client._resolve_endpoint()
    if (
        hasattr(decision_client, "_uses_openai_decisions_format")
        and decision_client._uses_openai_decisions_format(endpoint)
    ):
        return {_THUMBNAIL_ASSET_KEY: prepared_thumb.asset.to_input_image_dict()}
    return {_THUMBNAIL_ASSET_KEY: prepared_thumb.asset}


def process_first_validate(
    raw_body: bytes | str | dict[str, Any],
    *,
    config: AIConfig,
    repo: ValidationRepository,
    decision_client: DecisionClient,
    fetch_image_fn: Callable[[str], PreparedThumbnail] = fetch_and_prepare_jev_image,
    upload_bob_fn: Callable[..., str] = upload_thumbnail_to_bob,
    now: Optional[datetime] = None,
) -> HandlerOutcome:
    """Pure 2A First Validate workflow with null-safety, dedup, and transient retry rules."""
    if isinstance(raw_body, (bytes, bytearray)):
        raw_dict = json.loads(raw_body.decode("utf-8"))
    elif isinstance(raw_body, str):
        raw_dict = json.loads(raw_body)
    else:
        raw_dict = dict(raw_body)

    post = PostPayload.model_validate(raw_dict)

    url = (post.url or "").strip()
    if not url:
        logger.warning("Skipping post with missing/empty url")
        return HandlerOutcome(ack=True, skipped_reason="missing_url")

    post.url = url
    source = (post.source or "").strip() or "unknown"
    post.source = source
    post.metadata = dict(post.metadata or {})

    existing = repo.get_by_url(url)
    if existing is not None:
        logger.info(
            "Skipping duplicate post url=%s (existing status=%s)",
            url,
            existing.status,
        )
        return HandlerOutcome(ack=True, skipped_reason="duplicate")

    is_recent, age_reason, _ = check_date_recency(
        post.taken_at,
        max_age_days=config.first_validate.max_incident_age_days,
        now=now,
        require_date=False,
        label="post taken_at",
    )
    if not is_recent:
        logger.info("Rejecting outdated post in 2A url=%s (%s)", url, age_reason)
        result = FirstValidateResult(
            post_url=url,
            source=source,
            matched=False,
            reason=age_reason,
            evaluated_caption=False,
            evaluated_thumbnail=False,
            thumbnail_bob=None,
        )
        repo.save_first_validate(post, result)
        return HandlerOutcome(ack=True, result=result)

    caption = (post.caption or "").strip()
    thumbnail_ref = _resolve_thumbnail_ref(post)

    if not caption and not thumbnail_ref:
        result = FirstValidateResult(
            post_url=url,
            source=source,
            matched=False,
            reason="Both caption and thumbnail are empty",
            evaluated_caption=False,
            evaluated_thumbnail=False,
            thumbnail_bob=None,
        )
        repo.save_first_validate(post, result)
        return HandlerOutcome(ack=True, result=result)

    prepared_thumb: Optional[PreparedThumbnail] = None
    if thumbnail_ref:
        try:
            prepared_thumb = fetch_image_fn(thumbnail_ref)
        except MediaDownloadError as exc:
            if caption:
                logger.warning(
                    "Thumbnail download failed for %s (%s); falling back to caption-only",
                    url,
                    exc,
                )
                prepared_thumb = None
            else:
                result = FirstValidateResult(
                    post_url=url,
                    source=source,
                    matched=False,
                    reason=f"Thumbnail download failed and caption is empty: {exc}",
                    evaluated_caption=False,
                    evaluated_thumbnail=False,
                    thumbnail_bob=None,
                )
                repo.save_first_validate(post, result)
                return HandlerOutcome(ack=True, result=result)

    has_caption = bool(caption)
    has_thumbnail = prepared_thumb is not None

    state = build_first_validate_state(
        post,
        pilot_region=config.first_validate.pilot_region,
        asset_key=_THUMBNAIL_ASSET_KEY if has_thumbnail else None,
    )
    questions = build_first_validate_questions(
        pilot_region=config.first_validate.pilot_region,
        has_caption=has_caption,
        has_thumbnail=has_thumbnail,
    )
    assets = _build_thumbnail_assets(prepared_thumb, decision_client=decision_client)

    try:
        decision_response = decision_client.evaluate(
            state=state,
            questions=questions,
            assets=assets,
        )
    except DecisionAPIError as exc:
        logger.error(
            "Decision API error for %s (transient=%s): %s",
            url,
            exc.transient,
            exc,
        )
        return HandlerOutcome(ack=False, requeue=exc.transient)

    scores = extract_first_validate_scores(decision_response)
    matched, reason = evaluate_first_validate_gate(
        scores,
        config.first_validate,
        has_caption=has_caption,
        has_thumbnail=has_thumbnail,
    )

    if not matched:
        result = FirstValidateResult(
            post_url=url,
            source=source,
            matched=False,
            reason=reason,
            evaluated_caption=has_caption,
            evaluated_thumbnail=has_thumbnail,
            thumbnail_bob=None,
            scores=scores,
            raw_answers=decision_response.raw_answers_dict(),
        )
        repo.save_first_validate(post, result)
        return HandlerOutcome(ack=True, result=result)

    uploaded_bob_key: Optional[str] = None
    if prepared_thumb is not None:
        try:
            uploaded_bob_key = upload_bob_fn(
                prepared_thumb.raw_bytes,
                prepared_thumb.fmt,
                source,
                max_retries=config.storage.bob_max_retries,
                retry_backoff=config.storage.bob_retry_backoff,
            )
        except Exception as exc:
            logger.error(
                "BlockObject upload failed for %s: %s",
                url,
                exc,
            )
            return HandlerOutcome(ack=False, requeue=True)

    post.thumbnail_bob = uploaded_bob_key
    first_summary = FirstValidationSummary(
        matched=True,
        reason=reason,
        evaluated_caption=has_caption,
        evaluated_thumbnail=has_thumbnail,
        scores=scores,
    )
    existing_validations = dict(post.validations or {})
    existing_validations["first"] = first_summary.model_dump()
    post.validations = existing_validations

    result = FirstValidateResult(
        post_url=url,
        source=source,
        matched=True,
        reason=reason,
        evaluated_caption=has_caption,
        evaluated_thumbnail=has_thumbnail,
        thumbnail_bob=uploaded_bob_key,
        scores=scores,
        raw_answers=decision_response.raw_answers_dict(),
    )
    repo.save_first_validate(post, result)

    return HandlerOutcome(
        ack=True,
        forwarded_payload=post.to_crawler_dict(),
        result=result,
    )


def callback(
    ch: Channel,
    method,
    properties: BasicProperties,
    body: bytes,
    *,
    config: Optional[AIConfig] = None,
    repo: Optional[ValidationRepository] = None,
    decision_client: Optional[DecisionClient] = None,
    fetch_image_fn: Callable[[str], PreparedThumbnail] = fetch_and_prepare_jev_image,
    upload_bob_fn: Callable[..., str] = upload_thumbnail_to_bob,
) -> None:
    if config is None or repo is None or decision_client is None:
        default_cfg, default_repo, default_client = _get_defaults()
        config = config or default_cfg
        repo = repo or default_repo
        decision_client = decision_client or default_client

    outcome = process_first_validate(
        body,
        config=config,
        repo=repo,
        decision_client=decision_client,
        fetch_image_fn=fetch_image_fn,
        upload_bob_fn=upload_bob_fn,
    )

    if outcome.forwarded_payload is not None and outcome.result.matched:
        ch.exchange_declare(
            exchange=config.rabbitmq.crawler_exchange,
            exchange_type="direct",
            durable=True,
        )
        ch.basic_publish(
            exchange=config.rabbitmq.crawler_exchange,
            routing_key=config.rabbitmq.fulfill_routing_key,
            body=json.dumps(outcome.forwarded_payload),
        )
        
    if outcome.ack:
        ch.basic_ack(method.delivery_tag)
    else:
        ch.basic_nack(method.delivery_tag, requeue=outcome.requeue)
