from __future__ import annotations

import base64
import io
import subprocess
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal, Optional
from urllib.parse import urlsplit

import requests
from PIL import Image, ImageOps, UnidentifiedImageError

from services.bob import BlockObject

from .decision.types import ImageAsset

JEV_MIN_SIDE = 280
JEV_MAX_SIDE = 1568
JEV_MAX_BYTES = 16 * 1024 * 1024  # 16 MiB
_VIDEO_EXTENSIONS = (".mp4", ".webm", ".mov", ".m4v", ".mkv")


class MediaDownloadError(Exception):
    """Raised when downloading or decoding a thumbnail image fails."""


@dataclass(frozen=True)
class PreparedThumbnail:
    raw_bytes: bytes
    fmt: Literal["png", "jpg", "jpeg"]
    asset: ImageAsset


def _normalize_image_for_jev(img: Image.Image) -> tuple[Image.Image, bool]:
    """Normalize orientation and dimensions to Jev 1.14's [280, 1568] px bounds.

    Returns `(normalized_image, modified)` where `modified` is True if the
    image was transposed, resized, or padded.
    """
    modified = False

    transposed = ImageOps.exif_transpose(img)
    if transposed is not img:
        img = transposed
        modified = True

    w, h = img.size
    if w <= 0 or h <= 0:
        raise ValueError(f"Invalid image dimensions: {w}x{h}")

    if w > JEV_MAX_SIDE or h > JEV_MAX_SIDE:
        scale = min(JEV_MAX_SIDE / w, JEV_MAX_SIDE / h)
        new_w = max(1, min(JEV_MAX_SIDE, int(round(w * scale))))
        new_h = max(1, min(JEV_MAX_SIDE, int(round(h * scale))))
        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
        w, h = img.size
        modified = True

    if w < JEV_MIN_SIDE or h < JEV_MIN_SIDE:
        up_scale = max(JEV_MIN_SIDE / w, JEV_MIN_SIDE / h)
        scaled_w = int(round(w * up_scale))
        scaled_h = int(round(h * up_scale))

        if scaled_w <= JEV_MAX_SIDE and scaled_h <= JEV_MAX_SIDE:
            new_w = max(JEV_MIN_SIDE, min(JEV_MAX_SIDE, scaled_w))
            new_h = max(JEV_MIN_SIDE, min(JEV_MAX_SIDE, scaled_h))
            img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
        else:
            # Extreme aspect ratio (> 5.6:1): fit long side to JEV_MAX_SIDE and
            # letterbox/pad the short side to JEV_MIN_SIDE without distortion.
            fit_scale = min(JEV_MAX_SIDE / w, JEV_MAX_SIDE / h)
            fit_w = max(1, min(JEV_MAX_SIDE, int(round(w * fit_scale))))
            fit_h = max(1, min(JEV_MAX_SIDE, int(round(h * fit_scale))))
            if (fit_w, fit_h) != (w, h):
                img = img.resize((fit_w, fit_h), Image.Resampling.LANCZOS)
            canvas_w = max(JEV_MIN_SIDE, fit_w)
            canvas_h = max(JEV_MIN_SIDE, fit_h)
            mode = "RGBA" if img.mode == "RGBA" else "RGB"
            bg = (0, 0, 0, 255) if mode == "RGBA" else (0, 0, 0)
            canvas = Image.new(mode, (canvas_w, canvas_h), color=bg)
            src = img if img.mode == mode else img.convert(mode)
            canvas.paste(src, ((canvas_w - fit_w) // 2, (canvas_h - fit_h) // 2))
            img = canvas
        modified = True

    return img, modified


def _encode_image(img: Image.Image, fmt: Literal["png", "jpg", "jpeg"]) -> bytes:
    buf = io.BytesIO()
    if fmt == "png":
        if img.mode not in ("RGB", "RGBA", "L"):
            img = img.convert("RGB")
        img.save(buf, format="PNG")
    else:
        rgb = img if img.mode == "RGB" else img.convert("RGB")
        rgb.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def _is_video_url(url: str) -> bool:
    path = urlsplit(url).path.lower()
    return path.endswith(_VIDEO_EXTENSIONS)


def _is_video_content_type(headers: Any) -> bool:
    if not headers or not hasattr(headers, "get"):
        return False
    content_type = headers.get("Content-Type") or headers.get("content-type") or ""
    return isinstance(content_type, str) and content_type.strip().lower().startswith("video/")


def _run_ffmpeg_frame(
    input_target: str,
    *,
    seek_seconds: float,
    timeout: float,
    ffmpeg_bin: str = "ffmpeg",
) -> bytes:
    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-ss",
        str(seek_seconds),
        "-i",
        input_target,
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-q:v",
        "2",
        "pipe:1",
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise MediaDownloadError(
            f"ffmpeg binary '{ffmpeg_bin}' not found; cannot extract frame from video"
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise MediaDownloadError(
            f"ffmpeg timed out after {timeout}s extracting frame from video"
        ) from exc

    if proc.returncode == 0 and proc.stdout:
        return proc.stdout
    return b""


def _extract_video_frame(
    input_target: str,
    *,
    timeout: float,
    ffmpeg_bin: str = "ffmpeg",
    source_label: str = "",
) -> bytes:
    """Extract 1 representative JPEG frame (seek to 1s, fallback to 0s)."""
    frame = _run_ffmpeg_frame(
        input_target,
        seek_seconds=1.0,
        timeout=timeout,
        ffmpeg_bin=ffmpeg_bin,
    )
    if not frame:
        frame = _run_ffmpeg_frame(
            input_target,
            seek_seconds=0.0,
            timeout=timeout,
            ffmpeg_bin=ffmpeg_bin,
        )
    if not frame:
        label = source_label or input_target
        raise MediaDownloadError(f"ffmpeg could not extract a video frame from {label}")
    return frame


def _extract_video_frame_from_bytes(
    raw_bytes: bytes,
    *,
    timeout: float,
    ffmpeg_bin: str = "ffmpeg",
    source_label: str = "",
) -> bytes:
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=True) as tmp:
        tmp.write(raw_bytes)
        tmp.flush()
        return _extract_video_frame(
            tmp.name,
            timeout=timeout,
            ffmpeg_bin=ffmpeg_bin,
            source_label=source_label,
        )


def _prepare_image_bytes(raw_bytes: bytes, *, source_url: str) -> PreparedThumbnail:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img_format = (img.format or "").upper()
            if img_format == "PNG":
                fmt: Literal["png", "jpg", "jpeg"] = "png"
                storage_bytes = raw_bytes
            elif img_format in ("JPEG", "JPG"):
                fmt = "jpg"
                storage_bytes = raw_bytes
            else:
                storage_bytes = _encode_image(img, "jpg")
                fmt = "jpg"

            normalized_img, modified = _normalize_image_for_jev(img)
            asset_fmt: Literal["png", "jpg", "jpeg"] = fmt
            if modified or img_format not in ("PNG", "JPEG", "JPG") or len(storage_bytes) > JEV_MAX_BYTES:
                jev_bytes = _encode_image(normalized_img, asset_fmt)
                if len(jev_bytes) > JEV_MAX_BYTES and asset_fmt == "png":
                    asset_fmt = "jpg"
                    jev_bytes = _encode_image(normalized_img, "jpg")
            else:
                jev_bytes = storage_bytes
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise MediaDownloadError(f"Invalid or unsupported image from {source_url}: {exc}") from exc

    b64 = base64.b64encode(jev_bytes).decode("ascii")
    return PreparedThumbnail(
        raw_bytes=storage_bytes,
        fmt=fmt,
        asset=ImageAsset(format=asset_fmt, data_base64=b64),
    )


def fetch_and_prepare_jev_image(
    url: str,
    *,
    timeout: float = 20.0,
    session: Optional[requests.Session] = None,
    ffmpeg_bin: str = "ffmpeg",
) -> PreparedThumbnail:
    """Download an image (or extract a frame from a video URL) and normalize it for Jev 1.14."""
    is_video = _is_video_url(url)

    # Fast path: stream 1 frame directly from remote video URL via ffmpeg without
    # downloading the entire MP4 payload.
    if session is None and is_video:
        try:
            frame_bytes = _extract_video_frame(
                url,
                timeout=timeout,
                ffmpeg_bin=ffmpeg_bin,
                source_label=url,
            )
            return _prepare_image_bytes(frame_bytes, source_url=url)
        except MediaDownloadError:
            # Fall back to HTTP download + local temp-file ffmpeg extraction below.
            pass

    http = session or requests
    try:
        response = http.get(url, timeout=timeout)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise MediaDownloadError(f"Failed to download thumbnail from {url}: {exc}") from exc

    raw_bytes = response.content
    if not raw_bytes:
        raise MediaDownloadError(f"Empty thumbnail response from {url}")

    if is_video or _is_video_content_type(getattr(response, "headers", None)):
        frame_bytes = _extract_video_frame_from_bytes(
            raw_bytes,
            timeout=timeout,
            ffmpeg_bin=ffmpeg_bin,
            source_label=url,
        )
        return _prepare_image_bytes(frame_bytes, source_url=url)

    try:
        return _prepare_image_bytes(raw_bytes, source_url=url)
    except MediaDownloadError as img_exc:
        # Extensionless CDN URLs may serve video without a video/* Content-Type.
        try:
            frame_bytes = _extract_video_frame_from_bytes(
                raw_bytes,
                timeout=timeout,
                ffmpeg_bin=ffmpeg_bin,
                source_label=url,
            )
            return _prepare_image_bytes(frame_bytes, source_url=url)
        except MediaDownloadError:
            raise img_exc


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
