from __future__ import annotations

from contextlib import contextmanager
import mimetypes
import os
import tempfile
import uuid
from collections.abc import Iterator
from pathlib import Path, PurePosixPath
from urllib.parse import quote, urlparse

import requests
from huggingface_hub import HfApi
from huggingface_hub.errors import BucketBatchError, BucketNotFoundError, HfHubHTTPError
from huggingface_hub.utils import disable_progress_bars, logging as hf_logging

from dotenv import load_dotenv

load_dotenv()

_MIME_EXTENSION_OVERRIDES: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/wav": ".wav",
    "application/json": ".json",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "application/octet-stream": ".bin",
}

_DEFAULT_EXT = ".bin"
_DOWNLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MiB
_DOWNLOAD_TIMEOUT = 60  # seconds


def _is_url(path: Path | str) -> bool:
    if isinstance(path, Path):
        return False
    parsed = urlparse(path)
    return parsed.scheme.lower() in ("http", "https") and bool(parsed.netloc)


def _extract_ext_from_path(raw_path: str) -> str:
    suffix = PurePosixPath(raw_path.replace("\\", "/")).suffix.lower()
    if len(suffix) > 1 and len(suffix) <= 10 and suffix[1:].isalnum():
        return suffix
    return ""


def _extract_ext_from_content_type(content_type: str | None) -> str:
    if not content_type:
        return ""
    mime = content_type.split(";", 1)[0].strip().lower()
    if mime in _MIME_EXTENSION_OVERRIDES:
        return _MIME_EXTENSION_OVERRIDES[mime]
    guessed = mimetypes.guess_extension(mime) or ""
    return guessed.lower()


def _resolve_key(key: str, ext: str) -> str:
    normalized_ext = ext if ext.startswith(".") else f".{ext}" if ext else _DEFAULT_EXT
    clean_key = key.strip().lstrip("/")
    if not clean_key:
        return f"{uuid.uuid4()}{normalized_ext}"

    if PurePosixPath(clean_key).suffix:
        return clean_key
    return f"{clean_key}{normalized_ext}"


class BlockObject:
    """Object storage client backed directly by Hugging Face Buckets."""

    def __init__(self, repo: str = "", dir: str = "eg-dump", quiet: bool = True) -> None:
        resolved_repo = (repo or os.environ.get("HF_REPO", "")).strip().strip("/")
        if not resolved_repo:
            raise ValueError(
                "HF bucket repository is required. Pass `repo` or set HF_REPO."
            )

        token = os.environ.get("HF_TOKEN", "").strip()
        if not token:
            raise ValueError("HF_TOKEN environment variable is required.")

        self.repo: str = resolved_repo
        self.dir: str = dir.strip("/")
        self.quiet: bool = quiet
        self._token: str = token
        self._api: HfApi = HfApi(token=self._token)

    @contextmanager
    def _maybe_quiet(self) -> Iterator[None]:
        if not self.quiet:
            yield
            return

        prev_verbosity = hf_logging.get_verbosity()
        hf_logging.set_verbosity_error()
        try:
            with disable_progress_bars():
                yield
        finally:
            hf_logging.set_verbosity(prev_verbosity)

    def _remote_path(self, key: str) -> str:
        clean_key = key.strip().lstrip("/")
        if self.dir and not clean_key.startswith(f"{self.dir}/"):
            return f"{self.dir}/{clean_key}"
        return clean_key

    def put(
        self,
        content: str | bytes,
        key: str = "",
    ) -> str:
        """Upload raw string or bytes content as an object.

        Returns the full stored object key (`<dir>/<uuid>.<ext>` or `<dir>/<key>`).
        """
        if isinstance(content, str):
            data = content.encode("utf-8")
            ext = ".txt"
        else:
            data = content
            ext = _DEFAULT_EXT

        object_key = _resolve_key(key, ext)
        remote_path = self._remote_path(object_key)

        with self._maybe_quiet():
            self._api.batch_bucket_files(
                bucket_id=self.repo,
                add=[(data, remote_path)],
                token=self._token,
            )
        return remote_path

    def put_file(
        self,
        path: Path | str,
        headers: dict | None = None,
        key: str = "",
    ) -> str:
        """Upload an object from a local file path or an HTTP(S) URL.

        Returns the full stored object key (`<dir>/<uuid>.<ext>` or `<dir>/<key>`).
        """
        if _is_url(path):
            return self._put_from_url(str(path), headers=headers, key=key)
        return self._put_from_local(Path(path), key=key)

    def _put_from_local(self, local_path: Path, key: str = "") -> str:
        if not local_path.is_file():
            raise FileNotFoundError(f"Local file not found: {local_path}")

        ext = _extract_ext_from_path(str(local_path)) or _DEFAULT_EXT
        object_key = _resolve_key(key, ext)
        remote_path = self._remote_path(object_key)

        with self._maybe_quiet():
            self._api.batch_bucket_files(
                bucket_id=self.repo,
                add=[(local_path, remote_path)],
                token=self._token,
            )
        return remote_path

    def _put_from_url(
        self,
        url: str,
        headers: dict | None = None,
        key: str = "",
    ) -> str:
        tmp_path: Path | None = None
        try:
            with requests.get(
                url,
                headers=headers,
                stream=True,
                timeout=_DOWNLOAD_TIMEOUT,
            ) as response:
                response.raise_for_status()

                ext = (
                    _extract_ext_from_path(urlparse(url).path)
                    or _extract_ext_from_content_type(response.headers.get("Content-Type"))
                    or _DEFAULT_EXT
                )

                with tempfile.NamedTemporaryFile(
                    delete=False,
                    suffix=ext,
                ) as tmp_file:
                    tmp_path = Path(tmp_file.name)
                    for chunk in response.iter_content(chunk_size=_DOWNLOAD_CHUNK_SIZE):
                        if chunk:
                            tmp_file.write(chunk)

            object_key = _resolve_key(key, ext)
            remote_path = self._remote_path(object_key)

            with self._maybe_quiet():
                self._api.batch_bucket_files(
                    bucket_id=self.repo,
                    add=[(tmp_path, remote_path)],
                    token=self._token,
                )
            return remote_path
        finally:
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    def get(self, key: str) -> str:
        """Return the direct Hugging Face Bucket resolve URL for the full object key."""
        clean_key = (key or "").strip().lstrip("/")
        if not clean_key:
            raise ValueError("Object key must be a non-empty string.")

        encoded_path = quote(clean_key, safe="/")
        return f"https://huggingface.co/buckets/{self.repo}/resolve/{encoded_path}?download=true"

    def delete(self, key: str) -> bool:
        """Delete an object by full key from the bucket. Returns True on success, False on failure."""
        clean_key = (key or "").strip().lstrip("/")
        if not clean_key:
            return False

        try:
            with self._maybe_quiet():
                self._api.batch_bucket_files(
                    bucket_id=self.repo,
                    delete=[clean_key],
                    token=self._token,
                )
            return True
        except (BucketBatchError, BucketNotFoundError, HfHubHTTPError):
            return False
