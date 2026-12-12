from __future__ import annotations

import json
import logging

from pika.channel import Channel
from pika.spec import BasicProperties

from ..schemas import PostPayload

logger = logging.getLogger(__name__)


def callback(ch: Channel, method, properties: BasicProperties, body: bytes) -> None:
    """Router stub for Pilar 2B: Second Validate (`Location, Context, Date, Relevance` + Guardrails).

    Planned 2B implementation:
    1. Parse enriched `PostPayload` (including `data.thumbnail_frames` OCR + `data.comments`).
    2. Run `DecisionClient` (Jev 1.14) for fast calibrated gating (sensitivity tier, OPD routing,
       urgency score, sarcasm/repost checks).
    3. Run `AgyHarness` (`agy -p --output-format json --json-schema ...`) with
       `response_model=SecondValidateResult` for multi-comment synthesis, PII redaction,
       and 4-dimension verification.
    4. Persist results via `ValidationRepository.update_second_validate(...)` and forward
       to `services/core`.
    """
    try:
        payload = json.loads(body.decode("utf-8")) if isinstance(body, (bytes, bytearray)) else json.loads(body)
        post = PostPayload.model_validate(payload)
        logger.info(
            "[second_validate] Pending 2B implementation for url=%s (source=%s)",
            post.url,
            post.source,
        )
    except Exception as exc:
        logger.warning("[second_validate] Failed to parse payload in 2B stub: %s", exc)
    finally:
        ch.basic_ack(method.delivery_tag)
