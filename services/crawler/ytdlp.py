from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from .output import PostComment

_VIDEO_EXTENSIONS = ("mp4", "webm", "mov", "m4v", "mkv")


class YtDlpError(Exception):
    """Raised when yt-dlp execution or JSON parsing fails."""


@dataclass(frozen=True)
class YtDlpVideoStream:
    url: str
    http_headers: dict[str, str]
    width: Optional[int] = None
    height: Optional[int] = None
    ext: Optional[str] = None
    format_id: Optional[str] = None


@dataclass(frozen=True)
class YtDlpResult:
    post_id: str
    webpage_url: Optional[str]
    title: Optional[str]
    description: Optional[str]
    uploader: Optional[str]
    uploader_id: Optional[str]
    channel: Optional[str]
    taken_at: Optional[str]
    like_count: Optional[int]
    comment_count: Optional[int]
    duration: Optional[float]
    thumbnail_url: Optional[str]
    http_headers: dict[str, str]
    is_video: bool
    video_stream: Optional[YtDlpVideoStream]
    comments: list[PostComment]
    raw: dict[str, Any]


def _to_str(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def _to_int(value: Any) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _to_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
        return parsed if parsed > 0 else None
    except (TypeError, ValueError):
        return None


def _stringify_headers(raw_headers: Any) -> dict[str, str]:
    if not isinstance(raw_headers, dict):
        return {}
    return {
        str(k): str(v)
        for k, v in raw_headers.items()
        if k is not None and v is not None
    }


def _timestamp_to_iso(timestamp: Any, upload_date: Any = None) -> Optional[str]:
    if timestamp is not None and timestamp != "":
        if isinstance(timestamp, (int, float)) and not isinstance(timestamp, bool):
            try:
                return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()
            except (OSError, OverflowError, ValueError):
                pass
        elif isinstance(timestamp, str):
            text = timestamp.strip()
            if text.isdigit():
                try:
                    return datetime.fromtimestamp(int(text), tz=timezone.utc).isoformat()
                except (OSError, OverflowError, ValueError):
                    pass
            elif text:
                return text

    if isinstance(upload_date, str):
        cleaned = upload_date.strip()
        if len(cleaned) == 8 and cleaned.isdigit():
            try:
                dt = datetime.strptime(cleaned, "%Y%m%d").replace(tzinfo=timezone.utc)
                return dt.isoformat()
            except ValueError:
                pass
    return None


def _has_video(fmt: Any) -> bool:
    if not isinstance(fmt, dict):
        return False
    url = _to_str(fmt.get("url"))
    if not url:
        return False
    vcodec = fmt.get("vcodec")
    if isinstance(vcodec, str) and vcodec.strip().lower() == "none":
        return False
    if vcodec is not None:
        return True
    ext = (str(fmt.get("ext") or "")).strip().lower()
    return ext in _VIDEO_EXTENSIONS


def _select_video_stream(
    media_info: dict[str, Any],
    base_headers: dict[str, str],
) -> Optional[YtDlpVideoStream]:
    candidates: list[dict[str, Any]] = []

    req_formats = media_info.get("requested_formats")
    if isinstance(req_formats, list):
        for fmt in req_formats:
            if _has_video(fmt):
                candidates.append(fmt)

    if _has_video(media_info):
        candidates.append(media_info)

    formats = media_info.get("formats")
    if isinstance(formats, list):
        for fmt in reversed(formats):
            if _has_video(fmt):
                candidates.append(fmt)

    if not candidates:
        return None

    chosen = candidates[0]
    merged_headers = dict(base_headers)
    merged_headers.update(_stringify_headers(chosen.get("http_headers")))

    return YtDlpVideoStream(
        url=str(chosen["url"]).strip(),
        http_headers=merged_headers,
        width=_to_int(chosen.get("width")),
        height=_to_int(chosen.get("height")),
        ext=_to_str(chosen.get("ext")),
        format_id=_to_str(chosen.get("format_id")),
    )


def _select_thumbnail_url(media_info: dict[str, Any], info: dict[str, Any]) -> Optional[str]:
    direct = _to_str(media_info.get("thumbnail")) or _to_str(info.get("thumbnail"))
    if direct:
        return direct

    for container in (media_info, info):
        thumbs = container.get("thumbnails")
        if isinstance(thumbs, list):
            for item in reversed(thumbs):
                if isinstance(item, dict):
                    url = _to_str(item.get("url"))
                    if url:
                        return url
    return None


def _parse_comments(
    raw_comments: Any,
    *,
    post_id: str,
    max_comments: int,
) -> list[PostComment]:
    if not isinstance(raw_comments, list) or max_comments <= 0:
        return []

    parsed: list[PostComment] = []
    for item in raw_comments:
        if len(parsed) >= max_comments:
            break
        if not isinstance(item, dict):
            continue
        text = _to_str(item.get("text"))
        if not text:
            continue
        parsed.append(
            PostComment(
                post_id=post_id,
                text=text,
                author=_to_str(item.get("author")),
                author_id=_to_str(item.get("author_id")),
                timestamp=_timestamp_to_iso(item.get("timestamp")),
                like_count=_to_int(item.get("like_count")),
            )
        )
    return parsed


def parse_yt_dlp_info(info: dict[str, Any], *, max_comments: int = 50) -> YtDlpResult:
    if not isinstance(info, dict):
        raise YtDlpError(f"Expected dict from yt-dlp JSON output, got {type(info).__name__}")

    media_info = info
    if info.get("_type") == "playlist" and isinstance(info.get("entries"), list):
        for entry in info["entries"]:
            if isinstance(entry, dict) and entry:
                media_info = entry
                break

    post_id = _to_str(info.get("id")) or _to_str(media_info.get("id")) or ""
    base_headers = _stringify_headers(info.get("http_headers"))
    base_headers.update(_stringify_headers(media_info.get("http_headers")))

    video_stream = _select_video_stream(media_info, base_headers)
    thumbnail_url = _select_thumbnail_url(media_info, info)

    raw_comments = info.get("comments")
    if not isinstance(raw_comments, list):
        raw_comments = media_info.get("comments")

    comments = _parse_comments(raw_comments, post_id=post_id, max_comments=max(0, max_comments))
    comment_count = _to_int(info.get("comment_count"))
    if comment_count is None:
        comment_count = _to_int(media_info.get("comment_count"))
    if comment_count is None and isinstance(raw_comments, list) and raw_comments:
        comment_count = len(raw_comments)

    taken_at = _timestamp_to_iso(
        info.get("timestamp") if info.get("timestamp") is not None else media_info.get("timestamp"),
        info.get("upload_date") or media_info.get("upload_date"),
    )

    duration = _to_float(media_info.get("duration"))
    if duration is None:
        duration = _to_float(info.get("duration"))

    return YtDlpResult(
        post_id=post_id,
        webpage_url=_to_str(info.get("webpage_url")) or _to_str(media_info.get("webpage_url")),
        title=_to_str(info.get("title")) or _to_str(media_info.get("title")),
        description=_to_str(info.get("description")) or _to_str(media_info.get("description")),
        uploader=_to_str(info.get("uploader")) or _to_str(media_info.get("uploader")),
        uploader_id=_to_str(info.get("uploader_id")) or _to_str(media_info.get("uploader_id")),
        channel=_to_str(info.get("channel")) or _to_str(media_info.get("channel")),
        taken_at=taken_at,
        like_count=_to_int(info.get("like_count") if info.get("like_count") is not None else media_info.get("like_count")),
        comment_count=comment_count,
        duration=duration,
        thumbnail_url=thumbnail_url,
        http_headers=base_headers,
        is_video=video_stream is not None,
        video_stream=video_stream,
        comments=comments,
        raw=info,
    )


def fetch_post_info(
    url: str,
    *,
    yt_dlp_bin: str = "yt-dlp",
    timeout: float = 60.0,
    cookies_file: Optional[str] = None,
    proxy: Optional[str] = None,
    max_comments: int = 50,
    write_comments: bool = True,
) -> YtDlpResult:
    cmd = [
        yt_dlp_bin,
        "-J",
        "--no-warnings",
        "--no-download",
        "--no-playlist",
    ]
    if write_comments:
        cmd.append("--write-comments")
    if cookies_file:
        cmd.extend(["--cookies", cookies_file])
    if proxy:
        cmd.extend(["--proxy", proxy])
    cmd.append(url)

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise YtDlpError(f"yt-dlp binary '{yt_dlp_bin}' not found") from exc
    except subprocess.TimeoutExpired as exc:
        raise YtDlpError(f"yt-dlp timed out after {timeout}s for {url}") from exc

    if proc.returncode != 0:
        err_snippet = (proc.stderr or proc.stdout or "").strip()[:500]
        raise YtDlpError(
            f"yt-dlp exited with code {proc.returncode} for {url}: {err_snippet}"
        )

    stdout = (proc.stdout or "").strip()
    if not stdout:
        raise YtDlpError(f"yt-dlp returned empty JSON output for {url}")

    try:
        data = json.loads(stdout)
    except json.JSONDecodeError as exc:
        raise YtDlpError(f"yt-dlp returned invalid JSON for {url}: {exc}") from exc

    return parse_yt_dlp_info(data, max_comments=max_comments)
