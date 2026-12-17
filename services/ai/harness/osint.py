from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import requests

from services.bob import BlockObject

from ..config import AgyConfig
from ..schemas import OsintExtractionResult, OsintMetadata, PostPayload
from .agy import AgyHarness

logger = logging.getLogger(__name__)

_REPO_ROOT = Path(__file__).resolve().parents[3]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_http_url(ref: str) -> bool:
    lower = (ref or "").strip().lower()
    return lower.startswith("http://") or lower.startswith("https://")


def detect_image_ext(data: bytes, content_type: str = "") -> Optional[str]:
    """Validate image magic bytes and return file extension, or None if not an image."""
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return ".gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"

    if content_type.lower().startswith("image/"):
        subtype = content_type.split("/", 1)[1].split(";", 1)[0].strip().lower()
        if subtype in {"jpeg", "jpg"}:
            return ".jpg"
        if subtype in {"png", "webp", "gif"}:
            return f".{subtype}"
    return None


def _resolve_bob_candidates(
    ref: str,
    *,
    source: str,
    primary_subdir: str,
    bob_factory: Callable[..., BlockObject] = BlockObject,
) -> list[tuple[str, dict[str, str]]]:
    """Resolve a BlockObject key into candidate (url, headers) pairs.

    ``BlockObject.put()`` returns the full bucket key (e.g.
    ``eg-dump/thumbnails/instagram/<uuid>.jpg``) and ``BlockObject.get(key)``
    resolves that full key directly without prepending ``self.dir``.
    For backwards compatibility with legacy bare filenames (no ``/``), we also
    build ``eg-dump/<subdir>/<source>/<key>`` fallbacks.
    """
    clean_ref = (ref or "").strip().lstrip("/")
    if not clean_ref:
        return []

    headers: dict[str, str] = {"User-Agent": "Mozilla/5.0 (compatible; EvalGrand-OSINT/1.0)"}
    hf_token = os.environ.get("HF_TOKEN", "").strip()
    if hf_token:
        headers["Authorization"] = f"Bearer {hf_token}"

    try:
        bob = bob_factory()
    except Exception as exc:
        logger.debug("[osint] Could not initialize BlockObject for %s: %s", clean_ref, exc)
        return []

    candidate_keys: list[str] = []
    if "/" in clean_ref:
        candidate_keys.append(clean_ref)
    else:
        clean_source = (source or "unknown").strip().strip("/") or "unknown"
        subdirs = [primary_subdir]
        alt_subdir = "frames" if primary_subdir == "thumbnails" else "thumbnails"
        if alt_subdir not in subdirs:
            subdirs.append(alt_subdir)
        for subdir in subdirs:
            candidate_keys.append(f"eg-dump/{subdir}/{clean_source}/{clean_ref}")
        candidate_keys.append(clean_ref)

    candidates: list[tuple[str, dict[str, str]]] = []
    for key in candidate_keys:
        try:
            candidates.append((bob.get(key), dict(headers)))
        except Exception as exc:
            logger.debug("[osint] Could not build BlockObject URL for %s: %s", key, exc)
    return candidates


def download_image(
    ref: str,
    media_cache_dir: Path,
    *,
    source: str = "unknown",
    subdir: str = "frames",
    timeout: float = 20.0,
    no_cache: bool = False,
    session: Optional[requests.Session] = None,
    bob_factory: Callable[..., BlockObject] = BlockObject,
) -> Optional[Path]:
    """Download and validate an image (HTTP URL or BlockObject key) into media_cache_dir."""
    cleaned_ref = (ref or "").strip()
    if not cleaned_ref:
        return None

    media_cache_dir.mkdir(parents=True, exist_ok=True)
    if _is_http_url(cleaned_ref) or "/" in cleaned_ref.lstrip("/"):
        cache_input = cleaned_ref.lstrip("/")
    else:
        cache_input = f"{source}:{subdir}:{cleaned_ref}"
    cache_key = hashlib.sha256(cache_input.encode("utf-8")).hexdigest()[:16]
    if not no_cache:
        for existing in media_cache_dir.glob(f"{cache_key}.*"):
            if existing.is_file() and existing.stat().st_size > 0:
                return existing.resolve()

    if _is_http_url(cleaned_ref):
        headers = {"User-Agent": "Mozilla/5.0 (compatible; EvalGrand-OSINT/1.0)"}
        hf_token = os.environ.get("HF_TOKEN", "").strip()
        if hf_token and "huggingface.co/" in cleaned_ref:
            headers["Authorization"] = f"Bearer {hf_token}"
        candidates: list[tuple[str, dict[str, str]]] = [(cleaned_ref, headers)]
    else:
        candidates = _resolve_bob_candidates(
            cleaned_ref,
            source=source,
            primary_subdir=subdir,
            bob_factory=bob_factory,
        )

    http = session or requests
    for url, headers in candidates:
        try:
            resp = http.get(url, headers=headers, timeout=timeout)
            if resp.status_code != 200:
                logger.debug("[osint] Skipping image HTTP %s for %s", resp.status_code, url)
                continue
            content_type = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""
            payload = resp.content
        except requests.RequestException as exc:
            logger.warning("[osint] Image download failed for %s: %s", url, exc)
            continue

        ext = detect_image_ext(payload, content_type)
        if not ext:
            logger.debug(
                "[osint] Skipping non-image payload (%s, %dB) for %s",
                content_type or "unknown",
                len(payload),
                url,
            )
            continue

        out_path = (media_cache_dir / f"{cache_key}{ext}").resolve()
        out_path.write_bytes(payload)
        return out_path

    return None


def collect_image_refs(post: PostPayload) -> list[tuple[str, str]]:
    """Extract unique (ref, subdir) pairs from thumbnail_bob and data.thumbnail_frames."""
    refs: list[tuple[str, str]] = []
    seen: set[str] = set()

    def add(ref: Optional[str], subdir: str) -> None:
        cleaned = (ref or "").strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            refs.append((cleaned, subdir))

    thumb = (post.thumbnail_bob or "").strip()
    if thumb:
        add(thumb, "thumbnails")

    if post.data and post.data.thumbnail_frames:
        for idx, frame in enumerate(post.data.thumbnail_frames):
            frame_ref = (frame.frame_bob or "").strip()
            if not frame_ref:
                continue
            # First frame is often the thumbnail itself; subsequent frames live in `frames/`
            subdir = "thumbnails" if (frame_ref == thumb or (idx == 0 and not thumb)) else "frames"
            add(frame_ref, subdir)

    return refs


@dataclass(frozen=True)
class PreprocessedPost:
    clean_json_path: Path
    cleaned_data: dict[str, Any]
    images_inspected: int
    comments_inspected: int


def preprocess_post(
    post: PostPayload,
    *,
    cache_dir: Path,
    max_comments: int = 15,
    media_timeout: float = 20.0,
    no_cache: bool = False,
    download_fn: Callable[..., Optional[Path]] = download_image,
    max_incident_age_days: int = 3,
    now: Optional[datetime] = None,
) -> PreprocessedPost:
    """Download valid post images and write a pruned clean JSON file for the OSINT agent."""
    media_dir = cache_dir / "media"
    clean_dir = cache_dir / "clean"
    media_dir.mkdir(parents=True, exist_ok=True)
    clean_dir.mkdir(parents=True, exist_ok=True)

    source = (post.source or "unknown").strip() or "unknown"
    image_refs = collect_image_refs(post)
    local_images: list[str] = []
    for ref, subdir in image_refs:
        img_path = download_fn(
            ref,
            media_dir,
            source=source,
            subdir=subdir,
            timeout=media_timeout,
            no_cache=no_cache,
        )
        if img_path is not None:
            local_images.append(str(img_path))

    cleaned_comments: list[dict[str, Any]] = []
    frame_ocr: list[str] = []

    if post.data is not None:
        for comment in (post.data.comments or [])[:max_comments]:
            text = (comment.text or "").strip()
            if not text:
                continue
            cleaned_comments.append(
                {
                    "text": text,
                    "timestamp": comment.timestamp or "",
                }
            )
        for frame in post.data.thumbnail_frames or []:
            ocr_text = (frame.context or "").strip()
            if ocr_text:
                frame_ocr.append(ocr_text)

    ref_dt = now if now is not None else datetime.now(timezone.utc)
    current_date_utc = (
        ref_dt.astimezone(timezone.utc).date().isoformat()
        if ref_dt.tzinfo is not None
        else ref_dt.date().isoformat()
    )

    cleaned: dict[str, Any] = {
        "current_date_utc": current_date_utc,
        "max_incident_age_days": max_incident_age_days,
        "source": source,
        "taken_at": post.taken_at or "",
        "caption": post.caption or "",
        "followed_tags": list(post.followed_tags or []),
        "uploader": (post.data.uploader or "") if post.data else "",
        "channel": (post.data.channel or "") if post.data else "",
        "title": (post.data.title or "") if post.data else "",
        "media_type": (post.data.media_type or "") if post.data else "",
        "comments": cleaned_comments,
        "frame_ocr": frame_ocr,
        "local_images": local_images,
    }

    url_key = hashlib.sha256((post.url or json.dumps(cleaned, sort_keys=True)).encode("utf-8")).hexdigest()[:12]
    clean_path = (clean_dir / f"post_{url_key}_clean.json").resolve()
    clean_path.write_text(
        json.dumps(cleaned, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return PreprocessedPost(
        clean_json_path=clean_path,
        cleaned_data=cleaned,
        images_inspected=len(local_images),
        comments_inspected=len(cleaned_comments),
    )


@dataclass(frozen=True)
class OsintHarnessOutput:
    extraction: OsintExtractionResult
    metadata: OsintMetadata
    clean_json_path: Path


class OsintHarness:
    """Production Pilar 2B OSINT extraction harness backed by `AgyHarness`."""

    def __init__(
        self,
        config: Optional[AgyConfig] = None,
        *,
        agy_harness: Optional[AgyHarness] = None,
        download_fn: Callable[..., Optional[Path]] = download_image,
        repo_root: Optional[Path] = None,
        max_incident_age_days: int = 3,
    ) -> None:
        self.config = config or AgyConfig.from_env()
        self.agy = agy_harness or AgyHarness(config=self.config)
        self._download_fn = download_fn
        self._repo_root = (repo_root or _REPO_ROOT).resolve()
        self.max_incident_age_days = max(0, int(max_incident_age_days))

    def _build_prompt(self, clean_json_path: Path, *, current_date_utc: str) -> str:
        return (
            f"Follow your SOP to extract and verify the structured incident report from "
            f"{clean_json_path}. Inspect all local_images listed inside that file, review "
            f"caption/comments/frame_ocr, verify location/authorities/authority responses/context "
            f"with search_web, redact PII in context, and output only the JSON object. "
            f"Strict recency rule: today's UTC date is {current_date_utc}; set "
            f"is_recent_incident=false if the actual incident date is older than "
            f"{self.max_incident_age_days} days before {current_date_utc}, is an old repost, "
            f"or has no verifiable recent date."
        )

    def extract(
        self,
        post: PostPayload,
        *,
        no_cache: bool = False,
    ) -> OsintHarnessOutput:
        cache_dir = Path(self.config.cache_dir)
        if not cache_dir.is_absolute():
            cache_dir = (self._repo_root / cache_dir).resolve()

        started_at = _utc_now_iso()
        t0 = time.monotonic()

        preprocessed = preprocess_post(
            post,
            cache_dir=cache_dir,
            max_comments=self.config.max_comments,
            media_timeout=self.config.media_timeout,
            no_cache=no_cache,
            download_fn=self._download_fn,
            max_incident_age_days=self.max_incident_age_days,
        )

        prompt = self._build_prompt(
            preprocessed.clean_json_path,
            current_date_utc=preprocessed.cleaned_data["current_date_utc"],
        )
        run_res = self.agy.run(
            prompt,
            response_model=OsintExtractionResult,
            add_dirs=[str(cache_dir)],
            cwd=self._repo_root,
        )
        assert run_res.parsed is not None

        duration_seconds = round(time.monotonic() - t0, 3)
        meta = OsintMetadata(
            model=self.config.model,
            agent=self.config.agent,
            decision_model=None,
            executed_at=started_at,
            duration_seconds=duration_seconds,
            images_inspected=preprocessed.images_inspected,
            comments_inspected=preprocessed.comments_inspected,
        )

        return OsintHarnessOutput(
            extraction=run_res.parsed,
            metadata=meta,
            clean_json_path=preprocessed.clean_json_path,
        )
