from __future__ import annotations

import io
import logging
import os
import random
import subprocess
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Optional

import requests
from PIL import Image, UnidentifiedImageError

from services.bob import BlockObject

logger = logging.getLogger(__name__)


class FrameExtractionError(Exception):
    """Raised when ffmpeg cannot extract a video frame."""


class FrameUploadError(Exception):
    """Raised when uploading a frame or thumbnail to BlockObject fails."""


@dataclass(frozen=True)
class ResolvedThumbnail:
    bob_key: str
    image_bytes: bytes
    uploaded: bool


def _is_http_url(target: str) -> bool:
    lower = (target or "").strip().lower()
    return lower.startswith("http://") or lower.startswith("https://")


def _format_ffmpeg_headers(headers: Optional[dict[str, str]]) -> Optional[str]:
    if not headers:
        return None
    lines = [f"{k}: {v}" for k, v in headers.items() if k and v is not None]
    if not lines:
        return None
    return "\r\n".join(lines) + "\r\n"


def probe_video_duration(
    input_target: str,
    *,
    headers: Optional[dict[str, str]] = None,
    ffprobe_bin: str = "ffprobe",
    timeout: float = 30.0,
) -> Optional[float]:
    cmd = [ffprobe_bin, "-v", "error"]
    if _is_http_url(input_target):
        formatted_headers = _format_ffmpeg_headers(headers)
        if formatted_headers:
            cmd.extend(["-headers", formatted_headers])
    cmd.extend(
        [
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            input_target,
        ]
    )

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None

    if proc.returncode != 0:
        return None

    raw_val = (proc.stdout or "").strip()
    try:
        duration = float(raw_val)
        return duration if duration > 0 else None
    except ValueError:
        return None


def pick_random_timestamps(
    duration: Optional[float],
    count: int = 2,
    *,
    rng: Optional[random.Random] = None,
) -> list[float]:
    if count <= 0:
        return []

    if duration is None or duration <= 0:
        if count <= 2:
            return [1.0, 3.0][:count]
        return [round(0.5 + 1.5 * i, 3) for i in range(count)]

    if duration < 0.5:
        return [round(duration * (i + 1) / (count + 1), 3) for i in range(count)]

    r = rng if rng is not None else random
    start = duration * 0.1
    end = duration * 0.9
    span = end - start
    band_width = span / count
    margin = band_width * 0.1

    picks: list[float] = []
    for i in range(count):
        low = start + i * band_width + margin
        high = start + (i + 1) * band_width - margin
        if high <= low:
            ts = start + (i + 0.5) * band_width
        else:
            ts = r.uniform(low, high)
        picks.append(round(ts, 3))

    return sorted(picks)


def _run_ffmpeg_single_frame(
    input_target: str,
    *,
    seek_seconds: float,
    headers: Optional[dict[str, str]] = None,
    ffmpeg_bin: str = "ffmpeg",
    timeout: float = 30.0,
) -> bytes:
    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
    ]
    if _is_http_url(input_target):
        formatted_headers = _format_ffmpeg_headers(headers)
        if formatted_headers:
            cmd.extend(["-headers", formatted_headers])
    cmd.extend(
        [
            "-ss",
            f"{max(0.0, seek_seconds):.3f}",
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
    )

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise FrameExtractionError(f"ffmpeg binary '{ffmpeg_bin}' not found") from exc
    except subprocess.TimeoutExpired as exc:
        raise FrameExtractionError(
            f"ffmpeg timed out after {timeout}s extracting frame at {seek_seconds}s"
        ) from exc

    if proc.returncode == 0 and proc.stdout:
        return proc.stdout
    return b""


def _download_video_to_temp(
    url: str,
    *,
    headers: Optional[dict[str, str]] = None,
    timeout: float = 30.0,
    session: Optional[requests.Session] = None,
) -> tempfile.NamedTemporaryFile:
    http = session or requests
    try:
        resp = http.get(url, headers=headers, timeout=timeout)
        resp.raise_for_status()
    except requests.RequestException as exc:
        raise FrameExtractionError(f"Failed to download video from {url}: {exc}") from exc

    if not resp.content:
        raise FrameExtractionError(f"Empty video response from {url}")

    tmp = tempfile.NamedTemporaryFile(suffix=".mp4", delete=True)
    tmp.write(resp.content)
    tmp.flush()
    return tmp


def extract_video_frame(
    input_target: str,
    *,
    seek_seconds: float,
    headers: Optional[dict[str, str]] = None,
    ffmpeg_bin: str = "ffmpeg",
    timeout: float = 30.0,
    session: Optional[requests.Session] = None,
) -> bytes:
    frames = extract_video_frames(
        input_target,
        timestamps=[seek_seconds],
        headers=headers,
        ffmpeg_bin=ffmpeg_bin,
        timeout=timeout,
        session=session,
    )
    return frames[0]


def extract_video_frames(
    input_target: str,
    *,
    timestamps: list[float],
    headers: Optional[dict[str, str]] = None,
    ffmpeg_bin: str = "ffmpeg",
    timeout: float = 30.0,
    session: Optional[requests.Session] = None,
) -> list[bytes]:
    if not timestamps:
        return []

    is_remote = _is_http_url(input_target)
    extracted: list[bytes] = []
    temp_file: Optional[tempfile.NamedTemporaryFile] = None

    try:
        for ts in timestamps:
            target = temp_file.name if temp_file is not None else input_target
            active_headers = None if temp_file is not None else headers

            frame = _run_ffmpeg_single_frame(
                target,
                seek_seconds=ts,
                headers=active_headers,
                ffmpeg_bin=ffmpeg_bin,
                timeout=timeout,
            )

            if not frame and is_remote and temp_file is None:
                temp_file = _download_video_to_temp(
                    input_target,
                    headers=headers,
                    timeout=timeout,
                    session=session,
                )
                frame = _run_ffmpeg_single_frame(
                    temp_file.name,
                    seek_seconds=ts,
                    headers=None,
                    ffmpeg_bin=ffmpeg_bin,
                    timeout=timeout,
                )

            if not frame and ts > 0:
                fallback_target = temp_file.name if temp_file is not None else input_target
                fallback_headers = None if temp_file is not None else headers
                frame = _run_ffmpeg_single_frame(
                    fallback_target,
                    seek_seconds=0.0,
                    headers=fallback_headers,
                    ffmpeg_bin=ffmpeg_bin,
                    timeout=timeout,
                )

            if not frame:
                raise FrameExtractionError(
                    f"ffmpeg could not extract frame at {ts}s from {input_target}"
                )
            extracted.append(frame)
    finally:
        if temp_file is not None:
            temp_file.close()

    return extracted


def upload_image_to_bob(
    raw_bytes: bytes,
    fmt: str,
    source: str,
    *,
    subdir: str = "frames",
    max_retries: int = 2,
    retry_backoff: float = 0.5,
    bob_factory: Callable[..., BlockObject] = BlockObject,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> str:
    clean_source = (source or "unknown").strip().strip("/") or "unknown"
    clean_subdir = (subdir or "frames").strip().strip("/") or "frames"
    ext = (fmt or "jpg").lstrip(".").lower() or "jpg"
    object_key = f"{uuid.uuid4()}.{ext}"
    max_attempts = max(1, max_retries + 1)

    last_exc: Optional[Exception] = None
    for attempt in range(max_attempts):
        try:
            bob = bob_factory(dir=f"eg-dump/{clean_subdir}/{clean_source}")
            return bob.put(raw_bytes, key=object_key)
        except Exception as exc:
            last_exc = exc
            if attempt < max_attempts - 1:
                sleep_fn(retry_backoff * (2**attempt))
                continue
            raise FrameUploadError(
                f"BlockObject upload failed after {max_attempts} attempts: {exc}"
            ) from exc

    assert last_exc is not None
    raise FrameUploadError(str(last_exc)) from last_exc


def _normalize_image_for_storage(raw_bytes: bytes) -> tuple[bytes, str]:
    with Image.open(io.BytesIO(raw_bytes)) as img:
        fmt = (img.format or "").upper()
        if fmt == "PNG":
            return raw_bytes, "png"
        if fmt in ("JPEG", "JPG"):
            return raw_bytes, "jpg"
        buf = io.BytesIO()
        rgb = img if img.mode == "RGB" else img.convert("RGB")
        rgb.save(buf, format="JPEG", quality=90)
        return buf.getvalue(), "jpg"


def resolve_thumbnail_frame(
    *,
    thumbnail_bob: Optional[str],
    source: str,
    yt_dlp_thumbnail_url: Optional[str] = None,
    metadata_thumbnail_url: Optional[str] = None,
    headers: Optional[dict[str, str]] = None,
    timeout: float = 20.0,
    max_retries: int = 2,
    retry_backoff: float = 0.5,
    bob_factory: Callable[..., BlockObject] = BlockObject,
    session: Optional[requests.Session] = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> Optional[ResolvedThumbnail]:
    http = session or requests
    clean_source = (source or "unknown").strip().strip("/") or "unknown"
    thumb_val = (thumbnail_bob or "").strip()

    # Case 1: Existing BlockObject key uploaded by 2A (reuse without re-uploading)
    if thumb_val and not _is_http_url(thumb_val):
        try:
            bob = bob_factory(dir=f"eg-dump/thumbnails/{clean_source}")
            resolve_url = bob.get(thumb_val)
            auth_headers: dict[str, str] = {}
            hf_token = os.environ.get("HF_TOKEN", "").strip()
            if hf_token:
                auth_headers["Authorization"] = f"Bearer {hf_token}"
            resp = http.get(resolve_url, headers=auth_headers or None, timeout=timeout)
            resp.raise_for_status()
            if resp.content:
                with Image.open(io.BytesIO(resp.content)) as img:
                    img.verify()
                return ResolvedThumbnail(
                    bob_key=thumb_val,
                    image_bytes=resp.content,
                    uploaded=False,
                )
        except Exception as exc:
            logger.warning(
                "[frames] Failed to fetch existing thumbnail_bob=%s from BlockObject: %s",
                thumb_val,
                exc,
            )

    # Case 2: Fallback HTTP(S) thumbnail URLs -> download & upload to thumbnails/{source}
    candidate_urls: list[str] = []
    if thumb_val and _is_http_url(thumb_val):
        candidate_urls.append(thumb_val)
    for url in (yt_dlp_thumbnail_url, metadata_thumbnail_url):
        cleaned = (url or "").strip()
        if cleaned and _is_http_url(cleaned) and cleaned not in candidate_urls:
            candidate_urls.append(cleaned)

    for url in candidate_urls:
        try:
            resp = http.get(url, headers=headers, timeout=timeout)
            resp.raise_for_status()
            if not resp.content:
                continue
            stored_bytes, fmt = _normalize_image_for_storage(resp.content)
        except (requests.RequestException, UnidentifiedImageError, OSError, ValueError) as exc:
            logger.warning("[frames] Failed to download/decode thumbnail from %s: %s", url, exc)
            continue

        uploaded_key = upload_image_to_bob(
            stored_bytes,
            fmt,
            clean_source,
            subdir="thumbnails",
            max_retries=max_retries,
            retry_backoff=retry_backoff,
            bob_factory=bob_factory,
            sleep_fn=sleep_fn,
        )
        return ResolvedThumbnail(
            bob_key=uploaded_key,
            image_bytes=stored_bytes,
            uploaded=True,
        )

    return None
