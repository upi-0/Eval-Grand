from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional

from dotenv import load_dotenv

load_dotenv()


def _env_str(name: str, default: Optional[str] = None) -> Optional[str]:
    val = os.getenv(name)
    if val is None:
        return default
    cleaned = val.strip()
    return cleaned if cleaned else default


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw.strip())
    except ValueError:
        return default


@dataclass(frozen=True)
class FulfillConfig:
    yt_dlp_bin: str = "yt-dlp"
    yt_dlp_timeout: float = 60.0
    yt_dlp_cookies_file: Optional[str] = None
    yt_dlp_proxy: Optional[str] = None
    max_comments: int = 50
    max_frames: int = 3
    ffmpeg_bin: str = "ffmpeg"
    ffprobe_bin: str = "ffprobe"
    ffmpeg_timeout: float = 30.0
    http_timeout: float = 20.0
    bob_max_retries: int = 2
    bob_retry_backoff: float = 0.5
    ai_exchange: str = "ai"
    second_validate_routing_key: str = "second_validate"

    @classmethod
    def from_env(cls) -> "FulfillConfig":
        return cls(
            yt_dlp_bin=_env_str("YT_DLP_BIN", "yt-dlp") or "yt-dlp",
            yt_dlp_timeout=_env_float("YT_DLP_TIMEOUT", 60.0),
            yt_dlp_cookies_file=_env_str("YT_DLP_COOKIES_FILE", None),
            yt_dlp_proxy=_env_str("YT_DLP_PROXY", None),
            max_comments=max(0, _env_int("FULFILL_MAX_COMMENTS", 50)),
            max_frames=max(1, _env_int("FULFILL_MAX_FRAMES", 3)),
            ffmpeg_bin=_env_str("FFMPEG_BIN", "ffmpeg") or "ffmpeg",
            ffprobe_bin=_env_str("FFPROBE_BIN", "ffprobe") or "ffprobe",
            ffmpeg_timeout=_env_float("FFMPEG_TIMEOUT", 30.0),
            http_timeout=_env_float("FULFILL_HTTP_TIMEOUT", 20.0),
            bob_max_retries=max(0, _env_int("FULFILL_BOB_MAX_RETRIES", 2)),
            bob_retry_backoff=max(0.0, _env_float("FULFILL_BOB_RETRY_BACKOFF", 0.5)),
            ai_exchange=_env_str("AI_EXCHANGE", "ai") or "ai",
            second_validate_routing_key=(
                _env_str("AI_SECOND_VALIDATE_ROUTING_KEY", "second_validate")
                or "second_validate"
            ),
        )
