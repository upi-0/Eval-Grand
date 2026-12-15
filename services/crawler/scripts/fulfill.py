from __future__ import annotations

import json
import logging
import random
from collections.abc import Callable
from dataclasses import asdict, dataclass
from typing import Any, Optional

from pika.channel import Channel
from pika.spec import BasicProperties

from ..config import FulfillConfig
from ..frames import (
    FrameExtractionError,
    FrameUploadError,
    ResolvedThumbnail,
    extract_video_frames,
    pick_random_timestamps,
    probe_video_duration,
    resolve_thumbnail_frame,
    upload_image_to_bob,
)
from ..ocr import OCRError, extract_text
from ..output import PostComment, PostData, PostFrame, PostInformation
from ..ytdlp import YtDlpError, YtDlpResult, fetch_post_info

logger = logging.getLogger(__name__)

_DEFAULT_CONFIG: Optional[FulfillConfig] = None


def _get_default_config() -> FulfillConfig:
    global _DEFAULT_CONFIG
    if _DEFAULT_CONFIG is None:
        _DEFAULT_CONFIG = FulfillConfig.from_env()
    return _DEFAULT_CONFIG


@dataclass(frozen=True)
class FulfillOutcome:
    ack: bool
    requeue: bool = False
    forwarded_payload: Optional[dict[str, Any]] = None
    skipped_reason: Optional[str] = None


def _meta_str(metadata: Optional[dict[str, Any]], *keys: str) -> Optional[str]:
    if not isinstance(metadata, dict):
        return None
    for key in keys:
        val = metadata.get(key)
        if val is not None:
            text = str(val).strip()
            if text:
                return text
    return None


def _meta_int(metadata: Optional[dict[str, Any]], *keys: str) -> Optional[int]:
    if not isinstance(metadata, dict):
        return None
    for key in keys:
        val = metadata.get(key)
        if val is not None and not isinstance(val, bool):
            try:
                return int(val)
            except (TypeError, ValueError):
                continue
    return None


def _safe_ocr(
    ocr_fn: Callable[[bytes], Optional[str]],
    image_bytes: bytes,
    *,
    url: str,
) -> Optional[str]:
    try:
        return ocr_fn(image_bytes)
    except (OCRError, Exception) as exc:
        logger.warning("[fulfill] OCR failed for %s: %s", url, exc)
        return None


def _parse_existing_comments(raw_data: Any) -> list[PostComment]:
    if not isinstance(raw_data, dict):
        return []
    raw_comments = raw_data.get("comments")
    if not isinstance(raw_comments, list):
        return []
    result: list[PostComment] = []
    for item in raw_comments:
        if isinstance(item, dict) and item.get("text"):
            result.append(
                PostComment(
                    post_id=str(item.get("post_id") or ""),
                    text=str(item["text"]),
                    author=item.get("author"),
                    author_id=item.get("author_id"),
                    timestamp=item.get("timestamp"),
                    like_count=item.get("like_count"),
                )
            )
    return result


def process_fulfill(
    raw_body: bytes | str,
    *,
    config: Optional[FulfillConfig] = None,
    fetch_info_fn: Callable[..., YtDlpResult] = fetch_post_info,
    ocr_fn: Callable[[bytes], Optional[str]] = extract_text,
    resolve_thumb_fn: Callable[..., Optional[ResolvedThumbnail]] = resolve_thumbnail_frame,
    probe_duration_fn: Callable[..., Optional[float]] = probe_video_duration,
    extract_frames_fn: Callable[..., list[bytes]] = extract_video_frames,
    upload_frame_fn: Callable[..., str] = upload_image_to_bob,
    rng: Optional[random.Random] = None,
) -> FulfillOutcome:
    cfg = config or _get_default_config()

    try:
        decoded = raw_body.decode("utf-8") if isinstance(raw_body, (bytes, bytearray)) else str(raw_body)
        payload = json.loads(decoded)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        logger.warning("[fulfill] Skipping malformed JSON payload: %s", exc)
        return FulfillOutcome(ack=True, skipped_reason="malformed_json")

    if not isinstance(payload, dict):
        logger.warning("[fulfill] Skipping non-object JSON payload: %s", type(payload).__name__)
        return FulfillOutcome(ack=True, skipped_reason="malformed_json")

    url = str(payload.get("url") or "").strip()
    if not url:
        logger.warning("[fulfill] Skipping payload with missing url")
        return FulfillOutcome(ack=True, skipped_reason="missing_url")

    source = str(payload.get("source") or "unknown").strip() or "unknown"
    logger.info("[fulfill] Processing post source=%s url=%s", source, url)
    metadata = payload.get("metadata") if isinstance(payload.get("metadata"), dict) else None
    followed_tags = (
        list(payload["followed_tags"])
        if isinstance(payload.get("followed_tags"), list)
        else None
    )

    validations = payload.get("validations") if isinstance(payload.get("validations"), dict) else None

    post = PostInformation(
        source=source,
        url=url,
        taken_at=payload.get("taken_at"),
        caption=payload.get("caption"),
        thumbnail_bob=payload.get("thumbnail_bob"),
        data=None,
        metadata=metadata,
        followed_tags=followed_tags,
        looked_up=bool(payload.get("looked_up", False)),
        validations=validations,
    )

    yt_info: Optional[YtDlpResult] = None
    try:
        yt_info = fetch_info_fn(
            url,
            yt_dlp_bin=cfg.yt_dlp_bin,
            timeout=cfg.yt_dlp_timeout,
            cookies_file=cfg.yt_dlp_cookies_file,
            proxy=cfg.yt_dlp_proxy,
            max_comments=cfg.max_comments,
        )
    except YtDlpError as exc:
        logger.warning(
            "[fulfill] yt-dlp failed for %s; falling back to photo/thumbnail mode: %s",
            url,
            exc,
        )

    # Backfill missing top-level mandatory fields from yt-dlp
    if yt_info is not None:
        if not (post.caption or "").strip():
            backfill_caption = (yt_info.description or yt_info.title or "").strip()
            if backfill_caption:
                post.caption = backfill_caption
        if not (post.taken_at or "").strip() and yt_info.taken_at:
            post.taken_at = yt_info.taken_at

    post.fill_followed_tags()

    frames: list[PostFrame] = []
    metadata_thumb_url = _meta_str(post.metadata, "thumbnail_url")

    try:
        resolved_thumb = resolve_thumb_fn(
            thumbnail_bob=post.thumbnail_bob,
            source=post.source,
            yt_dlp_thumbnail_url=(yt_info.thumbnail_url if yt_info else None),
            metadata_thumbnail_url=metadata_thumb_url,
            headers=(yt_info.http_headers if yt_info else None),
            timeout=cfg.http_timeout,
            max_retries=cfg.bob_max_retries,
            retry_backoff=cfg.bob_retry_backoff,
        )
    except FrameUploadError as exc:
        logger.error("[fulfill] Thumbnail BlockObject upload failed for %s: %s", url, exc)
        return FulfillOutcome(ack=False, requeue=True)

    if resolved_thumb is not None:
        post.thumbnail_bob = resolved_thumb.bob_key
        if len(frames) < cfg.max_frames:
            thumb_ocr = _safe_ocr(ocr_fn, resolved_thumb.image_bytes, url=url)
            frames.append(PostFrame(frame_bob=resolved_thumb.bob_key, context=thumb_ocr))

    resolved_duration: Optional[float] = yt_info.duration if yt_info is not None else None

    if yt_info is not None and yt_info.is_video and yt_info.video_stream is not None:
        stream = yt_info.video_stream
        if resolved_duration is None or resolved_duration <= 0:
            resolved_duration = probe_duration_fn(
                stream.url,
                headers=stream.http_headers,
                ffprobe_bin=cfg.ffprobe_bin,
                timeout=cfg.ffmpeg_timeout,
            )

        video_slots = min(2, max(0, cfg.max_frames - len(frames)))
        if video_slots > 0:
            timestamps = pick_random_timestamps(
                resolved_duration,
                count=video_slots,
                rng=rng,
            )
            try:
                extracted_bytes = extract_frames_fn(
                    stream.url,
                    timestamps=timestamps,
                    headers=stream.http_headers,
                    ffmpeg_bin=cfg.ffmpeg_bin,
                    timeout=cfg.ffmpeg_timeout,
                )
            except FrameExtractionError as exc:
                logger.warning(
                    "[fulfill] Video frame extraction failed for %s; continuing with %d frame(s): %s",
                    url,
                    len(frames),
                    exc,
                )
                extracted_bytes = []

            for frame_bytes in extracted_bytes:
                if len(frames) >= cfg.max_frames:
                    break
                try:
                    frame_key = upload_frame_fn(
                        frame_bytes,
                        "jpg",
                        post.source,
                        subdir="frames",
                        max_retries=cfg.bob_max_retries,
                        retry_backoff=cfg.bob_retry_backoff,
                    )
                except FrameUploadError as exc:
                    logger.error("[fulfill] Frame BlockObject upload failed for %s: %s", url, exc)
                    return FulfillOutcome(ack=False, requeue=True)

                frame_ocr = _safe_ocr(ocr_fn, frame_bytes, url=url)
                frames.append(PostFrame(frame_bob=frame_key, context=frame_ocr))

    existing_comments = _parse_existing_comments(payload.get("data"))
    comments = yt_info.comments if yt_info is not None else existing_comments
    media_type = "video" if (yt_info is not None and yt_info.is_video) else "photo"

    post.data = PostData(
        thumbnail_frames=frames,
        comments=comments,
        uploader=(yt_info.uploader if yt_info else None)
        or _meta_str(post.metadata, "username", "full_name"),
        uploader_id=yt_info.uploader_id if yt_info else None,
        channel=yt_info.channel if yt_info else None,
        media_type=media_type,
        like_count=(
            yt_info.like_count
            if yt_info is not None and yt_info.like_count is not None
            else _meta_int(post.metadata, "like_count")
        ),
        comment_count=(
            yt_info.comment_count
            if yt_info is not None and yt_info.comment_count is not None
            else _meta_int(post.metadata, "comment_count")
        ),
        title=yt_info.title if yt_info else None,
        duration=resolved_duration,
    )
    post.looked_up = True

    logger.info(
        "[fulfill] Completed post source=%s url=%s media_type=%s frames=%d comments=%d",
        source,
        url,
        media_type,
        len(frames),
        len(comments),
    )

    return FulfillOutcome(
        ack=True,
        forwarded_payload=asdict(post),
    )


def callback(
    ch: Channel,
    method,
    properties: BasicProperties,
    body: bytes,
    *,
    config: Optional[FulfillConfig] = None,
    **process_kwargs: Any,
) -> None:
    cfg = config or _get_default_config()
    outcome = process_fulfill(body, config=cfg, **process_kwargs)

    if outcome.forwarded_payload is not None:
        ch.exchange_declare(
            exchange=cfg.ai_exchange,
            exchange_type="direct",
            durable=True,
        )
        ch.basic_publish(
            exchange=cfg.ai_exchange,
            routing_key=cfg.second_validate_routing_key,
            body=json.dumps(outcome.forwarded_payload),
        )
        logger.info(
            "[fulfill] Forwarded url=%s -> %s.%s",
            outcome.forwarded_payload.get("url"),
            cfg.ai_exchange,
            cfg.second_validate_routing_key,
        )

    if outcome.ack:
        ch.basic_ack(method.delivery_tag)
    else:
        ch.basic_nack(method.delivery_tag, requeue=outcome.requeue)
