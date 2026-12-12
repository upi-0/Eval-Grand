from __future__ import annotations

import base64
import io
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Optional

import requests
from PIL import Image, UnidentifiedImageError

from services.bob import BlockObject

from .decision.types import ImageAsset


class MediaDownloadError(Exception):
    """Raised when downloading or decoding a thumbnail image fails."""


@dataclass(frozen=True)
class PreparedThumbnail:
    raw_bytes: bytes
    fmt: Literal["png", "jpg", "jpeg"]
    asset: ImageAsset


def fetch_and_prepare_jev_image(
    url: str,
    *,
    timeout: float = 20.0,
    session: Optional[requests.Session] = None,
) -> PreparedThumbnail:
    """Download an image from `url` and normalize it to a Jev 1.14 `ImageAsset`."""
    http = session or requests
    try:
        response = http.get(url, timeout=timeout)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise MediaDownloadError(f"Failed to download thumbnail from {url}: {exc}") from exc

    raw_bytes = response.content
    if not raw_bytes:
        raise MediaDownloadError(f"Empty thumbnail response from {url}")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img_format = (img.format or "").upper()
            if img_format == "PNG":
                fmt: Literal["png", "jpg", "jpeg"] = "png"
                final_bytes = raw_bytes
            elif img_format in ("JPEG", "JPG"):
                fmt = "jpg"
                final_bytes = raw_bytes
            else:
                rgb = img.convert("RGB")
                buf = io.BytesIO()
                rgb.save(buf, format="JPEG", quality=90)
                final_bytes = buf.getvalue()
                fmt = "jpg"
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise MediaDownloadError(f"Invalid or unsupported image from {url}: {exc}") from exc

    b64 = base64.b64encode(final_bytes).decode("ascii")
    return PreparedThumbnail(
        raw_bytes=final_bytes,
        fmt=fmt,
        asset=ImageAsset(format=fmt, data_base64=b64),
    )


def upload_thumbnail_to_bob(
    raw_bytes: bytes,
    fmt: str,
    source: str,
    *,
    max_retries: int = 2,
    retry_backoff: float = 0.5,
    bob_factory: Callable[..., BlockObject] = BlockObject,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> str:
    """Upload thumbnail bytes to `BlockObject` with retry.

    Note: `BlockObject.put(bytes, key=...)` defaults to `.bin` unless `key`
    already carries a file suffix, so we always generate `<uuid>.<fmt>`.
    """
    clean_source = (source or "unknown").strip().strip("/") or "unknown"
    ext = fmt.lstrip(".").lower() or "jpg"
    object_key = f"{uuid.uuid4()}.{ext}"
    max_attempts = max(1, max_retries + 1)

    last_exc: Optional[Exception] = None
    for attempt in range(max_attempts):
        try:
            bob = bob_factory(dir=f"eg-dump/thumbnails/{clean_source}")
            return bob.put(raw_bytes, key=object_key)
        except Exception as exc:
            last_exc = exc
            if attempt < max_attempts - 1:
                sleep_fn(retry_backoff * (2**attempt))
                continue
            raise

    assert last_exc is not None
    raise last_exc
