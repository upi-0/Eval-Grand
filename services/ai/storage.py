# ============================================================================
# TEMPORARY STANDALONE CRUD WRAPPER (services/ai)
# NOTE: The global database system for Eval Grand is not defined yet.
# This module wraps SQLite CRUD operations in a standalone repository so
# services/ai can deduplicate and persist matched/rejected posts now, and be
# refactored cleanly into the shared database service later.
# ============================================================================

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from .schemas import FirstValidateResult, PostPayload


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass(frozen=True)
class StoredPostRecord:
    url: str
    source: str
    status: str  # "matched" | "rejected"
    stage: str  # "first_validate" | "second_validate"
    thumbnail_bob: Optional[str]
    reason: str
    scores: dict[str, Any]
    payload: dict[str, Any]
    created_at: str
    updated_at: str


class ValidationRepository:
    """Standalone SQLite repository for storing matched & rejected posts."""

    def __init__(self, db_path: str | Path = "services/ai/data/validation.sqlite3") -> None:
        self.db_path = str(db_path)
        self._persistent_conn: Optional[sqlite3.Connection] = None

        if self.db_path == ":memory:":
            self._persistent_conn = sqlite3.connect(":memory:", check_same_thread=False)
            self._persistent_conn.row_factory = sqlite3.Row
        else:
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)

        self.init_schema()

    def _connect(self) -> sqlite3.Connection:
        if self._persistent_conn is not None:
            return self._persistent_conn
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _close_if_ephemeral(self, conn: sqlite3.Connection) -> None:
        if self._persistent_conn is None:
            conn.close()

    def init_schema(self) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS validated_posts (
                    url TEXT PRIMARY KEY,
                    source TEXT NOT NULL,
                    status TEXT NOT NULL,
                    stage TEXT NOT NULL,
                    thumbnail_bob TEXT,
                    reason TEXT NOT NULL,
                    scores_json TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_validated_posts_status
                ON validated_posts (status)
                """
            )
            conn.commit()
        finally:
            self._close_if_ephemeral(conn)

    @staticmethod
    def _row_to_record(row: sqlite3.Row) -> StoredPostRecord:
        return StoredPostRecord(
            url=row["url"],
            source=row["source"],
            status=row["status"],
            stage=row["stage"],
            thumbnail_bob=row["thumbnail_bob"],
            reason=row["reason"],
            scores=json.loads(row["scores_json"]) if row["scores_json"] else {},
            payload=json.loads(row["payload_json"]) if row["payload_json"] else {},
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def get_by_url(self, url: str) -> Optional[StoredPostRecord]:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT * FROM validated_posts WHERE url = ?",
                (url,),
            ).fetchone()
            return self._row_to_record(row) if row is not None else None
        finally:
            self._close_if_ephemeral(conn)

    def exists(self, url: str) -> bool:
        return self.get_by_url(url) is not None

    def save_first_validate(
        self,
        post: PostPayload,
        result: FirstValidateResult,
    ) -> StoredPostRecord:
        now = _utc_now_iso()
        status = "matched" if result.matched else "rejected"
        scores_json = json.dumps(result.scores.model_dump())
        payload_json = json.dumps(post.to_crawler_dict())

        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO validated_posts (
                    url, source, status, stage, thumbnail_bob,
                    reason, scores_json, payload_json, created_at, updated_at
                )
                VALUES (?, ?, ?, 'first_validate', ?, ?, ?, ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET
                    source = excluded.source,
                    status = excluded.status,
                    stage = excluded.stage,
                    thumbnail_bob = excluded.thumbnail_bob,
                    reason = excluded.reason,
                    scores_json = excluded.scores_json,
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (
                    result.post_url,
                    result.source,
                    status,
                    result.thumbnail_bob,
                    result.reason,
                    scores_json,
                    payload_json,
                    now,
                    now,
                ),
            )
            conn.commit()
        finally:
            self._close_if_ephemeral(conn)

        record = self.get_by_url(result.post_url)
        assert record is not None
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
        existing = self.get_by_url(url)
        now = _utc_now_iso()

        if existing is None:
            merged_scores: dict[str, Any] = {"second_validate": scores_or_result}
            next_payload = payload if payload is not None else {}
            next_reason = reason if reason is not None else ""
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO validated_posts (
                        url, source, status, stage, thumbnail_bob,
                        reason, scores_json, payload_json, created_at, updated_at
                    )
                    VALUES (?, ?, ?, 'second_validate', ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        url,
                        source,
                        status,
                        thumbnail_bob,
                        next_reason,
                        json.dumps(merged_scores),
                        json.dumps(next_payload),
                        now,
                        now,
                    ),
                )
                conn.commit()
            finally:
                self._close_if_ephemeral(conn)
            record = self.get_by_url(url)
            assert record is not None
            return record

        merged_scores = dict(existing.scores)
        merged_scores["second_validate"] = scores_or_result
        next_payload = payload if payload is not None else existing.payload
        next_reason = reason if reason is not None else existing.reason
        next_thumb = thumbnail_bob if thumbnail_bob is not None else existing.thumbnail_bob

        conn = self._connect()
        try:
            conn.execute(
                """
                UPDATE validated_posts
                SET status = ?,
                    stage = 'second_validate',
                    thumbnail_bob = ?,
                    reason = ?,
                    scores_json = ?,
                    payload_json = ?,
                    updated_at = ?
                WHERE url = ?
                """,
                (
                    status,
                    next_thumb,
                    next_reason,
                    json.dumps(merged_scores),
                    json.dumps(next_payload),
                    now,
                    url,
                ),
            )
            conn.commit()
        finally:
            self._close_if_ephemeral(conn)

        record = self.get_by_url(url)
        assert record is not None
        return record

    def list_by_status(self, status: str, limit: int = 100) -> list[StoredPostRecord]:
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT * FROM validated_posts
                WHERE status = ?
                ORDER BY updated_at DESC
                LIMIT ?
                """,
                (status, limit),
            ).fetchall()
            return [self._row_to_record(r) for r in rows]
        finally:
            self._close_if_ephemeral(conn)

    def delete_by_url(self, url: str) -> bool:
        conn = self._connect()
        try:
            cur = conn.execute("DELETE FROM validated_posts WHERE url = ?", (url,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            self._close_if_ephemeral(conn)

    def close(self) -> None:
        if self._persistent_conn is not None:
            self._persistent_conn.close()
            self._persistent_conn = None
