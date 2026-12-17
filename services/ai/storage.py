from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

import requests

from .config import StorageConfig
from .schemas import FirstValidateResult, PostPayload

logger = logging.getLogger(__name__)

_INTERNAL_AI_BASE_PATH = "/api/v1/internal/ai/validated-posts"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class StorageAPIError(RuntimeError):
    """Raised when the Core internal AI storage HTTP API returns an error."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        transient: bool = False,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.transient = transient


@dataclass(frozen=True)
class StoredPostRecord:
    url: str
    source: str
    status: str  # "matched" | "rejected" | 2B publishing_decision
    stage: str  # "first_validate" | "second_validate"
    thumbnail_bob: Optional[str]
    reason: str
    scores: dict[str, Any]
    payload: dict[str, Any]
    created_at: str
    updated_at: str

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "StoredPostRecord":
        return cls(
            url=str(data["url"]),
            source=str(data["source"]),
            status=str(data["status"]),
            stage=str(data["stage"]),
            thumbnail_bob=data.get("thumbnail_bob"),
            reason=str(data.get("reason") or ""),
            scores=dict(data.get("scores") or {}),
            payload=dict(data.get("payload") or {}),
            created_at=str(data.get("created_at") or ""),
            updated_at=str(data.get("updated_at") or ""),
        )


class ValidationRepository:
    """HTTP CRUD client for `services/core`'s `/api/v1/internal/ai/validated-posts*` API."""

    def __init__(
        self,
        *,
        base_url: str = "http://localhost:3000",
        api_key: str = "",
        timeout: float = 15.0,
        max_retries: int = 2,
        retry_backoff: float = 0.5,
        session: Optional[requests.Session] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.base_url = base_url.strip().rstrip("/")
        self.api_key = api_key.strip()
        self.timeout = timeout
        self.max_retries = max(0, max_retries)
        self.retry_backoff = max(0.0, retry_backoff)
        self._owns_session = session is None
        self._session = session or requests.Session()
        self._sleep = sleep_fn

    @classmethod
    def from_config(
        cls,
        config: StorageConfig,
        *,
        session: Optional[requests.Session] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> "ValidationRepository":
        return cls(
            base_url=config.core_api_base_url,
            api_key=config.core_internal_api_key,
            timeout=config.core_api_timeout,
            max_retries=config.core_api_max_retries,
            retry_backoff=config.core_api_retry_backoff,
            session=session,
            sleep_fn=sleep_fn,
        )

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.api_key:
            headers["X-Internal-API-Key"] = self.api_key
        return headers

    def _url(self, suffix: str = "") -> str:
        return f"{self.base_url}{_INTERNAL_AI_BASE_PATH}{suffix}"

    def _request(
        self,
        method: str,
        suffix: str = "",
        *,
        params: Optional[dict[str, Any]] = None,
        json_body: Optional[dict[str, Any]] = None,
        allow_404: bool = False,
    ) -> Optional[dict[str, Any]]:
        url = self._url(suffix)
        headers = self._headers()
        if json_body is not None:
            headers["Content-Type"] = "application/json"

        last_err: Optional[StorageAPIError] = None
        for attempt in range(self.max_retries + 1):
            try:
                resp = self._session.request(
                    method,
                    url,
                    params=params,
                    json=json_body,
                    headers=headers,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                last_err = StorageAPIError(
                    f"Core storage HTTP {method} {url} connection error: {exc}",
                    transient=True,
                )
                if attempt < self.max_retries:
                    delay = self.retry_backoff * (2**attempt)
                    logger.warning(
                        "[storage] Transient connection error on %s %s (attempt %d/%d): %s; retrying in %.2fs",
                        method,
                        url,
                        attempt + 1,
                        self.max_retries + 1,
                        exc,
                        delay,
                    )
                    self._sleep(delay)
                    continue
                raise last_err from exc

            if allow_404 and resp.status_code == 404:
                return None

            if 200 <= resp.status_code < 300:
                try:
                    return resp.json()
                except ValueError as exc:
                    raise StorageAPIError(
                        f"Core storage HTTP {method} {url} returned invalid JSON: {exc}",
                        status_code=resp.status_code,
                        transient=False,
                    ) from exc

            is_transient = resp.status_code >= 500 or resp.status_code == 429
            last_err = StorageAPIError(
                f"Core storage HTTP {method} {url} failed with status {resp.status_code}: {resp.text[:300]}",
                status_code=resp.status_code,
                transient=is_transient,
            )
            if is_transient and attempt < self.max_retries:
                delay = self.retry_backoff * (2**attempt)
                logger.warning(
                    "[storage] Transient HTTP %d on %s %s (attempt %d/%d); retrying in %.2fs",
                    resp.status_code,
                    method,
                    url,
                    attempt + 1,
                    self.max_retries + 1,
                    delay,
                )
                self._sleep(delay)
                continue
            raise last_err

        assert last_err is not None
        raise last_err

    def get_by_url(self, url: str) -> Optional[StoredPostRecord]:
        data = self._request("GET", "/by-url", params={"url": url}, allow_404=True)
        if data is None:
            return None
        record_data = data.get("record")
        if record_data is None:
            return None
        return StoredPostRecord.from_dict(record_data)

    def exists(self, url: str) -> bool:
        return self.get_by_url(url) is not None

    def save_first_validate(
        self,
        post: PostPayload,
        result: FirstValidateResult,
    ) -> StoredPostRecord:
        status = "matched" if result.matched else "rejected"
        body = {
            "url": result.post_url,
            "source": result.source,
            "status": status,
            "thumbnail_bob": result.thumbnail_bob,
            "reason": result.reason,
            "complaint_category": result.scores.complaint_category,
            "scores": result.scores.model_dump(),
            "payload": post.to_crawler_dict(),
        }
        data = self._request("PUT", "/first-validate", json_body=body)
        key = "item" if "item" in data.keys() else "record"
        
        assert data is not None
        return StoredPostRecord.from_dict(data[key])

    def update_second_validate(
        self,
        url: str,
        *,
        status: str,
        scores_or_result: dict[str, Any],
        payload: Optional[dict[str, Any]] = None,
        reason: Optional[str] = None,
        source: str = "unknown",
        thumbnail_bob: Optional[str] = None,
    ) -> StoredPostRecord:
        body: dict[str, Any] = {
            "url": url,
            "status": status,
            "scores_or_result": scores_or_result,
            "payload": payload,
            "reason": reason,
            "source": source,
            "thumbnail_bob": thumbnail_bob,
        }
        data = self._request("PATCH", "/second-validate", json_body=body)
        key = "item" if "item" in data.keys() else "record"

        assert data is not None
        return StoredPostRecord.from_dict(data[key])

    def list_by_status(self, status: str, limit: int = 100) -> list[StoredPostRecord]:
        data = self._request("GET", "", params={"status": status, "limit": limit})
        assert data is not None
        return [StoredPostRecord.from_dict(item) for item in data.get("records", [])]

    def delete_by_url(self, url: str) -> bool:
        data = self._request("DELETE", "/by-url", params={"url": url})
        assert data is not None
        return bool(data.get("deleted", False))

    def close(self) -> None:
        if self._owns_session:
            self._session.close()


class InMemoryValidationRepository:
    """Lightweight in-memory repository implementing the ValidationRepository interface for offline unit tests."""

    def __init__(self) -> None:
        self._records: dict[str, StoredPostRecord] = {}

    def get_by_url(self, url: str) -> Optional[StoredPostRecord]:
        return self._records.get(url)

    def exists(self, url: str) -> bool:
        return url in self._records

    def save_first_validate(
        self,
        post: PostPayload,
        result: FirstValidateResult,
    ) -> StoredPostRecord:
        now = _utc_now_iso()
        existing = self._records.get(result.post_url)
        created_at = existing.created_at if existing is not None else now
        record = StoredPostRecord(
            url=result.post_url,
            source=result.source,
            status="matched" if result.matched else "rejected",
            stage="first_validate",
            thumbnail_bob=result.thumbnail_bob,
            reason=result.reason,
            scores=result.scores.model_dump(),
            payload=post.to_crawler_dict(),
            created_at=created_at,
            updated_at=now,
        )
        self._records[result.post_url] = record
        return record

    def update_second_validate(
        self,
        url: str,
        *,
        status: str,
        scores_or_result: dict[str, Any],
        payload: Optional[dict[str, Any]] = None,
        reason: Optional[str] = None,
        source: str = "unknown",
        thumbnail_bob: Optional[str] = None,
    ) -> StoredPostRecord:
        now = _utc_now_iso()
        existing = self._records.get(url)
        if existing is None:
            record = StoredPostRecord(
                url=url,
                source=source,
                status=status,
                stage="second_validate",
                thumbnail_bob=thumbnail_bob,
                reason=reason if reason is not None else "",
                scores={"second_validate": scores_or_result},
                payload=payload if payload is not None else {},
                created_at=now,
                updated_at=now,
            )
        else:
            merged_scores = dict(existing.scores)
            merged_scores["second_validate"] = scores_or_result
            record = StoredPostRecord(
                url=url,
                source=existing.source,
                status=status,
                stage="second_validate",
                thumbnail_bob=thumbnail_bob if thumbnail_bob is not None else existing.thumbnail_bob,
                reason=reason if reason is not None else existing.reason,
                scores=merged_scores,
                payload=payload if payload is not None else existing.payload,
                created_at=existing.created_at,
                updated_at=now,
            )
        self._records[url] = record
        return record

    def list_by_status(self, status: str, limit: int = 100) -> list[StoredPostRecord]:
        matched = [r for r in self._records.values() if r.status == status]
        matched.sort(key=lambda r: r.updated_at, reverse=True)
        return matched[:limit]

    def delete_by_url(self, url: str) -> bool:
        return self._records.pop(url, None) is not None

    def close(self) -> None:
        pass
