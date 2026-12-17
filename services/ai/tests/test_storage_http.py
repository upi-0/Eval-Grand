from __future__ import annotations

import json
import unittest
from unittest.mock import MagicMock

import requests

from services.ai.config import StorageConfig
from services.ai.schemas import FirstValidateResult, FirstValidateScores, PostPayload
from services.ai.storage import StorageAPIError, StoredPostRecord, ValidationRepository


def _mock_response(status_code: int = 200, json_body: dict | None = None) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.text = json.dumps(json_body) if json_body is not None else ""
    if json_body is not None:
        resp.json.return_value = json_body
    else:
        resp.json.side_effect = ValueError("No JSON")
    return resp


def _sample_record_dict(**overrides) -> dict:
    base = {
        "url": "https://instagram.com/p/abc/",
        "source": "instagram",
        "status": "matched",
        "stage": "first_validate",
        "thumbnail_bob": "thumb.jpg",
        "reason": "Passed 2A",
        "scores": {"caption_actionable": 0.9},
        "payload": {"url": "https://instagram.com/p/abc/", "source": "instagram"},
        "created_at": "2026-12-16T00:00:00+00:00",
        "updated_at": "2026-12-16T00:00:00+00:00",
    }
    base.update(overrides)
    return base


class TestValidationRepositoryHttp(unittest.TestCase):
    def _make_repo(self, session: MagicMock) -> ValidationRepository:
        cfg = StorageConfig(
            core_api_base_url="http://core-api:3000/",
            core_internal_api_key="secret-internal-key",
            core_api_timeout=10.0,
            core_api_max_retries=2,
            core_api_retry_backoff=0.0,
        )
        return ValidationRepository.from_config(cfg, session=session, sleep_fn=lambda _: None)

    def test_get_by_url_200_and_404_and_exists(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.request.return_value = _mock_response(200, {"record": _sample_record_dict()})
        repo = self._make_repo(session)

        rec = repo.get_by_url("https://instagram.com/p/abc/")
        self.assertIsInstance(rec, StoredPostRecord)
        self.assertEqual(rec.url, "https://instagram.com/p/abc/")
        self.assertEqual(rec.status, "matched")

        call_args = session.request.call_args
        self.assertEqual(call_args.args[0], "GET")
        self.assertEqual(call_args.args[1], "http://core-api:3000/api/v1/internal/ai/validated-posts/by-url")
        self.assertEqual(call_args.kwargs["params"], {"url": "https://instagram.com/p/abc/"})
        self.assertEqual(call_args.kwargs["headers"]["X-Internal-API-Key"], "secret-internal-key")

        session.request.return_value = _mock_response(404, {"error": {"code": "NOT_FOUND"}})
        self.assertIsNone(repo.get_by_url("https://instagram.com/p/missing/"))
        self.assertFalse(repo.exists("https://instagram.com/p/missing/"))

    def test_save_first_validate_sends_put_with_complaint_category(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.request.return_value = _mock_response(200, {"record": _sample_record_dict()})
        repo = self._make_repo(session)

        post = PostPayload(source="instagram", url="https://instagram.com/p/abc/", caption="Jalan rusak")
        res = FirstValidateResult(
            post_url="https://instagram.com/p/abc/",
            source="instagram",
            matched=True,
            reason="Passed 2A",
            evaluated_caption=True,
            evaluated_thumbnail=False,
            thumbnail_bob="thumb.jpg",
            scores=FirstValidateScores(
                caption_actionable=0.9,
                complaint_category="public_infrastructure",
            ),
        )

        saved = repo.save_first_validate(post, res)
        self.assertEqual(saved.status, "matched")

        call_args = session.request.call_args
        self.assertEqual(call_args.args[0], "PUT")
        self.assertEqual(
            call_args.args[1],
            "http://core-api:3000/api/v1/internal/ai/validated-posts/first-validate",
        )
        body = call_args.kwargs["json"]
        self.assertEqual(body["url"], "https://instagram.com/p/abc/")
        self.assertEqual(body["status"], "matched")
        self.assertEqual(body["complaint_category"], "public_infrastructure")
        self.assertEqual(body["thumbnail_bob"], "thumb.jpg")
        self.assertEqual(call_args.kwargs["headers"]["X-Internal-API-Key"], "secret-internal-key")

    def test_update_second_validate_list_and_delete(self) -> None:
        session = MagicMock(spec=requests.Session)
        repo = self._make_repo(session)

        session.request.return_value = _mock_response(
            200,
            {"record": _sample_record_dict(stage="second_validate", status="auto_publish")},
        )
        updated = repo.update_second_validate(
            "https://instagram.com/p/abc/",
            status="auto_publish",
            scores_or_result={"priority_score": 0.85},
            payload={"post": {}},
            reason="Auto-published",
            source="instagram",
            thumbnail_bob="thumb.jpg",
        )
        self.assertEqual(updated.stage, "second_validate")
        self.assertEqual(session.request.call_args.args[0], "PATCH")
        self.assertEqual(
            session.request.call_args.args[1],
            "http://core-api:3000/api/v1/internal/ai/validated-posts/second-validate",
        )

        session.request.return_value = _mock_response(
            200, {"records": [_sample_record_dict(status="auto_publish")]}
        )
        items = repo.list_by_status("auto_publish", limit=25)
        self.assertEqual(len(items), 1)
        self.assertEqual(session.request.call_args.kwargs["params"], {"status": "auto_publish", "limit": 25})

        session.request.return_value = _mock_response(200, {"deleted": True})
        self.assertTrue(repo.delete_by_url("https://instagram.com/p/abc/"))
        self.assertEqual(session.request.call_args.args[0], "DELETE")
        self.assertEqual(
            session.request.call_args.kwargs["params"],
            {"url": "https://instagram.com/p/abc/"},
        )

    def test_retries_on_transient_5xx_and_connection_error_but_not_401(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.request.side_effect = [
            requests.ConnectionError("connection refused"),
            _mock_response(503, {"error": "unavailable"}),
            _mock_response(200, {"record": _sample_record_dict()}),
        ]
        repo = self._make_repo(session)

        rec = repo.get_by_url("https://instagram.com/p/abc/")
        self.assertIsNotNone(rec)
        self.assertEqual(session.request.call_count, 3)

        session.request.reset_mock(side_effect=True)
        session.request.return_value = _mock_response(401, {"error": "unauthorized"})
        with self.assertRaises(StorageAPIError) as ctx:
            repo.get_by_url("https://instagram.com/p/abc/")
        self.assertFalse(ctx.exception.transient)
        self.assertEqual(ctx.exception.status_code, 401)
        self.assertEqual(session.request.call_count, 1)


if __name__ == "__main__":
    unittest.main()
