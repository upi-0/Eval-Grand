from __future__ import annotations

import io
import json
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

from pydantic import ValidationError
from PIL import Image

from services.ai.config import (
    AIConfig,
    AgyConfig,
    DecisionConfig,
    FirstValidateCriteriaConfig,
    RabbitMQConfig,
    StorageConfig,
)
from services.ai.criteria import (
    build_second_validate_questions,
    build_second_validate_state,
    evaluate_second_validate_gate,
    extract_second_validate_priority,
)
from services.ai.decision import DecisionAPIError, DecisionClient, DecisionResponse
from services.ai.harness import (
    AgyHarness,
    AgyHarnessError,
    OsintHarness,
    OsintHarnessOutput,
    collect_image_refs,
    detect_image_ext,
    download_image,
    preprocess_post,
)
from services.ai.schemas import (
    AuthorityInfo,
    CoreReportPayload,
    FirstValidateResult,
    FirstValidateScores,
    LocationInfo,
    OsintExtractionResult,
    OsintMetadata,
    PostCommentPayload,
    PostDataPayload,
    PostFramePayload,
    PostPayload,
    SecondValidatePriorityScores,
)
from services.ai.scripts.second_validate import (
    callback as second_validate_callback,
    process_second_validate,
)
from services.ai.storage import InMemoryValidationRepository


def _make_jpeg_bytes(size: tuple[int, int] = (320, 240)) -> bytes:
    img = Image.new("RGB", size, color=(30, 140, 220))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def _make_config(cache_dir: str = "services/ai/data/cache") -> AIConfig:
    return AIConfig(
        rabbitmq=RabbitMQConfig(
            core_exchange="core",
            core_report_routing_key="report",
        ),
        decision=DecisionConfig(
            base_url="https://api.typesafe.ai",
            endpoint="systemone",
            api_key="test-key",
            model="jev-1.14",
            max_retries=1,
            retry_backoff=0.0,
        ),
        first_validate=FirstValidateCriteriaConfig(pilot_region="Aceh"),
        storage=StorageConfig(),
        agy=AgyConfig(
            binary="agy",
            agent="osint-extractor",
            mode="auto",
            model="gemini-4-hydrogen-medium",
            effort="medium",
            timeout_seconds=120,
            cache_dir=cache_dir,
            max_comments=5,
        ),
    )


def _recent_date_str(days_ago: int = 1) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).date().isoformat()


def _recent_ts_str(days_ago: int = 1) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).replace(microsecond=0).isoformat()


def _sample_extraction(**overrides) -> OsintExtractionResult:
    base = {
        "date": _recent_date_str(1),
        "location": LocationInfo(
            provinsi="Aceh",
            regency="Aceh Tengah",
            type="KABUPATEN",
            kecamatan="Ketol",
            jalan="Jalan Buter - Pondok Balik",
        ),
        "authorities": [
            AuthorityInfo(
                name="BPBD Kabupaten Aceh Tengah",
                score="high",
                confidence="high",
                response="BPBD telah menetapkan area longsor sebagai zona merah.",
                source=["https://kompas.com/contoh-aceh-tengah"],
            ),
            AuthorityInfo(
                name="Dinas PUPR Provinsi Aceh",
                score="high",
                confidence="medium",
                response=None,
                source=[],
            ),
        ],
        "context": (
            "Longsoran tanah di Desa Pondok Balik, Kecamatan Ketol, Kabupaten Aceh Tengah "
            "memutus akses Jalan Buter–Pondok Balik dan mengancam lahan warga."
        ),
        "category": ["Bencana Alam", "Tanah Longsor", "Kerusakan Infrastruktur"],
        "confidence": "high",
        "sources": ["https://kompas.com/contoh-aceh-tengah"],
        "is_recent_incident": True,
        "is_genuine_complaint": True,
        "sensitivity_tier": "public_service",
    }
    base.update(overrides)
    return OsintExtractionResult(**base)


def _sample_post_dict(with_first_validation: bool = True) -> dict:
    payload = {
        "source": "instagram:tags",
        "url": "https://instagram.com/reel/aceh-longsor-1/",
        "taken_at": _recent_ts_str(1),
        "caption": "Ngeri banget longsor di #aceh #longsor",
        "thumbnail_bob": "thumb-001.jpg",
        "followed_tags": ["#aceh", "#longsor"],
        "looked_up": True,
        "data": {
            "thumbnail_frames": [
                {"frame_bob": "thumb-001.jpg", "context": None},
                {"frame_bob": "frame-002.jpg", "context": "JALAN PUTUS KETOL"},
            ],
            "comments": [
                {
                    "post_id": "abc",
                    "text": "Ini di Pondok Balik Kecamatan Ketol bang",
                    "author": "warga1",
                    "timestamp": "2026-02-14T11:00:00+00:00",
                    "like_count": 2,
                }
            ],
            "uploader": "Warga Aceh",
            "channel": "warga_aceh",
            "media_type": "video",
            "like_count": 99999,
            "comment_count": 500,
            "title": "Longsor Ketol",
            "duration": 45.0,
        },
    }
    if with_first_validation:
        payload["validations"] = {
            "first": {
                "matched": True,
                "reason": "Passed 2A First Validate criteria",
                "evaluated_caption": True,
                "evaluated_thumbnail": True,
                "scores": {"caption_actionable": 0.91, "thumbnail_actionable": 0.88},
            }
        }
    return payload


class TestOsintHarnessAndMedia(unittest.TestCase):
    def test_detect_image_ext_valid_and_rejects_html(self) -> None:
        jpg = _make_jpeg_bytes()
        self.assertEqual(detect_image_ext(jpg), ".jpg")
        self.assertIsNone(detect_image_ext(b"<html>404 Not Found</html>", "text/html"))

    def test_download_image_supports_bob_key_and_cache(self) -> None:
        jpg = _make_jpeg_bytes()
        session = MagicMock()
        resp = MagicMock()
        resp.status_code = 200
        resp.content = jpg
        resp.headers = {"Content-Type": "image/jpeg"}
        session.get.return_value = resp

        fake_bob = MagicMock()
        fake_bob.get.side_effect = lambda key: f"https://huggingface.co/buckets/test/resolve/{key}?download=true"
        bob_factory = MagicMock(return_value=fake_bob)

        full_key = "eg-dump/frames/instagram:tags/frame-002.jpg"
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            path1 = download_image(
                full_key,
                media_dir,
                source="instagram:tags",
                subdir="frames",
                session=session,
                bob_factory=bob_factory,
            )
            self.assertIsNotNone(path1)
            self.assertTrue(path1.exists())
            self.assertEqual(path1.suffix, ".jpg")
            self.assertEqual(session.get.call_count, 1)
            bob_factory.assert_called_once_with()
            fake_bob.get.assert_called_once_with(full_key)

            # Second call reuses cache without hitting HTTP again
            path2 = download_image(
                full_key,
                media_dir,
                source="instagram:tags",
                subdir="frames",
                session=session,
                bob_factory=bob_factory,
            )
            self.assertEqual(path1, path2)
            self.assertEqual(session.get.call_count, 1)

            # Legacy bare key without prefix still resolves via eg-dump/<subdir>/<source>/<key>
            fake_bob.get.reset_mock()
            path3 = download_image(
                "legacy-thumb.jpg",
                media_dir,
                source="instagram:tags",
                subdir="thumbnails",
                session=session,
                bob_factory=bob_factory,
            )
            self.assertIsNotNone(path3)
            self.assertEqual(
                fake_bob.get.call_args_list[0].args[0],
                "eg-dump/thumbnails/instagram:tags/legacy-thumb.jpg",
            )

    def test_preprocess_post_prunes_comments_and_includes_frame_ocr(self) -> None:
        post = PostPayload.model_validate(_sample_post_dict())
        post.data.comments = [
            PostCommentPayload(text=f"Komentar {i}", timestamp="2026-02-14T11:00:00Z")
            for i in range(10)
        ]

        with tempfile.TemporaryDirectory() as tmp:
            fake_img = Path(tmp) / "img.jpg"
            fake_img.write_bytes(_make_jpeg_bytes())

            pre = preprocess_post(
                post,
                cache_dir=Path(tmp),
                max_comments=3,
                download_fn=lambda *a, **kw: fake_img,
            )
            self.assertTrue(pre.clean_json_path.exists())
            self.assertEqual(pre.images_inspected, 2)
            self.assertEqual(pre.comments_inspected, 3)
            self.assertEqual(pre.cleaned_data["frame_ocr"], ["JALAN PUTUS KETOL"])
            self.assertEqual(len(pre.cleaned_data["comments"]), 3)

    def test_agy_harness_extracts_wrapped_fenced_json(self) -> None:
        extraction = _sample_extraction()
        wrapped = {
            "result": f"Some preamble\n```json\n{extraction.model_dump_json()}\n```\nDone."
        }
        fake_proc = subprocess.CompletedProcess(
            args=["agy"],
            returncode=0,
            stdout=f"[info] starting agy...\n{json.dumps(wrapped)}\n",
            stderr="",
        )
        harness = AgyHarness(
            config=AgyConfig(binary="agy", agent="osint-extractor", mode="auto"),
            runner=MagicMock(return_value=fake_proc),
        )
        res = harness.run("Extract incident", response_model=OsintExtractionResult)
        self.assertIsNotNone(res.parsed)
        self.assertEqual(res.parsed.location.regency, "Aceh Tengah")
        self.assertEqual(res.parsed.location.type, "KABUPATEN")
        self.assertEqual(res.parsed.location.kecamatan, "Ketol")
        self.assertEqual(len(res.parsed.authorities), 2)
        self.assertIsNotNone(res.parsed.authorities[0].response)
        self.assertIsNone(res.parsed.authorities[1].response)

    def test_osint_harness_extract_populates_metadata(self) -> None:
        post = PostPayload.model_validate(_sample_post_dict())
        extraction = _sample_extraction()

        with tempfile.TemporaryDirectory() as tmp:
            fake_img = Path(tmp) / "thumb.jpg"
            fake_img.write_bytes(_make_jpeg_bytes())

            fake_proc = subprocess.CompletedProcess(
                args=["agy"], returncode=0, stdout=extraction.model_dump_json(), stderr=""
            )
            cfg = AgyConfig(
                binary="agy",
                agent="osint-extractor",
                mode="auto",
                model="gemini-4-hydrogen-medium",
                cache_dir=tmp,
            )
            agy = AgyHarness(config=cfg, runner=MagicMock(return_value=fake_proc))
            harness = OsintHarness(
                config=cfg,
                agy_harness=agy,
                download_fn=lambda *a, **kw: fake_img,
            )

            out = harness.extract(post)
            self.assertEqual(out.extraction.location.provinsi, "Aceh")
            self.assertEqual(out.extraction.location.regency, "Aceh Tengah")
            self.assertEqual(out.extraction.location.type, "KABUPATEN")
            self.assertEqual(out.metadata.model, "gemini-4-hydrogen-medium")
            self.assertEqual(out.metadata.agent, "osint-extractor")
            self.assertEqual(out.metadata.images_inspected, 2)
            self.assertEqual(out.metadata.comments_inspected, 1)
            self.assertGreaterEqual(out.metadata.duration_seconds, 0.0)


class TestSecondValidateCriteriaAndGate(unittest.TestCase):
    def test_state_excludes_virality_and_includes_extraction(self) -> None:
        post = PostPayload.model_validate(_sample_post_dict())
        extraction = _sample_extraction()
        state = build_second_validate_state(extraction, post, pilot_region="Aceh")

        serialized = json.dumps(state)
        self.assertNotIn("like_count", serialized)
        self.assertNotIn("99999", serialized)
        self.assertEqual(state["osint_extraction"]["location"]["regency"], "Aceh Tengah")
        self.assertEqual(state["osint_extraction"]["location"]["type"], "KABUPATEN")
        self.assertEqual(state["osint_extraction"]["location"]["kecamatan"], "Ketol")
        self.assertEqual(state["evidence_signals"]["ocr_text_count"], 1)
        self.assertTrue(state["evidence_signals"]["has_authority_response"])

    def test_priority_computation_from_decision_response(self) -> None:
        resp = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "urgency_impact": {"type": "noul", "noul": 0.9},
                    "evidence_completeness": {"type": "noul", "noul": 0.8},
                },
            }
        )
        scores = extract_second_validate_priority(resp)
        self.assertAlmostEqual(scores.priority_score, 0.65 * 0.9 + 0.35 * 0.8, places=4)

    def test_publishing_gate_rules(self) -> None:
        priority = SecondValidatePriorityScores(
            urgency_impact=0.8, evidence_completeness=0.8, priority_score=0.8
        )

        # High confidence public_service -> auto_publish
        dec, _ = evaluate_second_validate_gate(_sample_extraction(), priority)
        self.assertEqual(dec, "auto_publish")

        # Sensitive legal -> always human_verifier
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(sensitivity_tier="sensitive_legal", confidence="high"),
            priority,
        )
        self.assertEqual(dec, "human_verifier")

        # Medium confidence -> human_verifier
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(confidence="medium"),
            priority,
        )
        self.assertEqual(dec, "human_verifier")

        # Low confidence -> needs_more_evidence
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(confidence="low"),
            priority,
        )
        self.assertEqual(dec, "needs_more_evidence")

        # Old repost -> reject
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(is_recent_incident=False),
            priority,
        )
        self.assertEqual(dec, "reject")

        # Not genuine complaint -> reject
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(is_genuine_complaint=False),
            priority,
        )
        self.assertEqual(dec, "reject")

        # Strict 3-day date cutoff: 4-day-old incident date rejected even if LLM sets is_recent_incident=True
        ref_now = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
        dec, reason = evaluate_second_validate_gate(
            _sample_extraction(date="2026-12-13", is_recent_incident=True),
            priority,
            max_age_days=3,
            now=ref_now,
        )
        self.assertEqual(dec, "reject")
        self.assertIn("Outdated", reason)

        # Missing/unparseable incident date rejected strictly
        dec, reason = evaluate_second_validate_gate(
            _sample_extraction(date="", is_recent_incident=True),
            priority,
            max_age_days=3,
            now=ref_now,
        )
        self.assertEqual(dec, "reject")
        self.assertIn("Missing or unparseable", reason)

        # Exactly 3 days old passes
        dec, _ = evaluate_second_validate_gate(
            _sample_extraction(date="2026-12-14", is_recent_incident=True),
            priority,
            max_age_days=3,
            now=ref_now,
        )
        self.assertEqual(dec, "auto_publish")


class TestLocationInfoSchema(unittest.TestCase):
    def test_valid_kota_and_kabupaten(self) -> None:
        kota = LocationInfo(provinsi="Jawa Barat", regency="Bandung", type="KOTA", kecamatan="Cinambo")
        self.assertEqual(kota.regency, "Bandung")
        self.assertEqual(kota.type, "KOTA")

        kab = LocationInfo(provinsi="Jawa Barat", regency="Bandung", type="KABUPATEN", kecamatan="Cileunyi")
        self.assertEqual(kab.regency, "Bandung")
        self.assertEqual(kab.type, "KABUPATEN")

    def test_strips_prefixes_and_normalizes_case(self) -> None:
        loc1 = LocationInfo.model_validate(
            {"provinsi": "DKI Jakarta", "regency": "Kota Administrasi Jakarta Timur", "type": "kota"}
        )
        self.assertEqual(loc1.regency, "Jakarta Timur")
        self.assertEqual(loc1.type, "KOTA")

        loc2 = LocationInfo.model_validate(
            {"provinsi": "Jawa Barat", "regency": "Kab. Garut", "type": None}
        )
        self.assertEqual(loc2.regency, "Garut")
        self.assertEqual(loc2.type, "KABUPATEN")

    def test_unconfirmed_regency_coerces_type_to_none(self) -> None:
        empty = LocationInfo.model_validate({"provinsi": "", "regency": "", "type": "KOTA"})
        self.assertEqual(empty.regency, "")
        self.assertIsNone(empty.type)

    def test_invalid_regency_type_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            LocationInfo.model_validate({"provinsi": "Jawa Barat", "regency": "Bandung", "type": "PROVINSI"})


class TestSecondValidateWorker(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = _make_config()
        self.repo = InMemoryValidationRepository()
        self.ch = MagicMock()
        self.method = SimpleNamespace(delivery_tag=77)
        self.props = MagicMock()

    def tearDown(self) -> None:
        self.repo.close()

    def _mock_harness(self, extraction: OsintExtractionResult | None = None) -> MagicMock:
        harness = MagicMock(spec=OsintHarness)
        harness.extract.return_value = OsintHarnessOutput(
            extraction=extraction or _sample_extraction(),
            metadata=OsintMetadata(
                model="gemini-4-hydrogen-medium",
                agent="osint-extractor",
                executed_at="2026-12-15T01:30:00+00:00",
                duration_seconds=4.2,
                images_inspected=2,
                comments_inspected=1,
            ),
            clean_json_path=Path("/tmp/clean.json"),
        )
        return harness

    def _mock_decision(self, urgency: float = 0.9, evidence: float = 0.8) -> MagicMock:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "urgency_impact": {"type": "noul", "noul": urgency},
                    "evidence_completeness": {"type": "noul", "noul": evidence},
                },
            }
        )
        return client

    def test_happy_path_publishes_core_payload_and_upserts_sqlite(self) -> None:
        harness = self._mock_harness()
        decision = self._mock_decision()
        body = json.dumps(_sample_post_dict(with_first_validation=True)).encode("utf-8")

        second_validate_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            repo=self.repo,
            osint_harness=harness,
            decision_client=decision,
        )

        self.ch.basic_ack.assert_called_once_with(77)
        self.ch.exchange_declare.assert_called_once_with(
            exchange="core", exchange_type="direct", durable=True
        )
        self.ch.basic_publish.assert_called_once()
        pub_kwargs = self.ch.basic_publish.call_args.kwargs
        self.assertEqual(pub_kwargs["exchange"], "core")
        self.assertEqual(pub_kwargs["routing_key"], "report")

        core_dict = json.loads(pub_kwargs["body"])
        self.assertEqual(set(core_dict.keys()), {"post", "validations", "osint"})
        # Validate against CoreReportPayload
        parsed_core = CoreReportPayload.model_validate(core_dict)
        self.assertNotIn("validations", parsed_core.post)
        self.assertIsNotNone(parsed_core.validations.first)
        self.assertTrue(parsed_core.validations.first.matched)
        self.assertEqual(parsed_core.validations.second.publishing_decision, "auto_publish")
        self.assertAlmostEqual(parsed_core.validations.second.priority_score, 0.865, places=4)
        self.assertEqual(parsed_core.validations.second.authorities[0].name, "BPBD Kabupaten Aceh Tengah")
        self.assertEqual(parsed_core.osint.model, "gemini-4-hydrogen-medium")
        self.assertEqual(parsed_core.osint.decision_model, "jev-1.14")
        self.assertEqual(parsed_core.osint.images_inspected, 2)

        saved = self.repo.get_by_url("https://instagram.com/reel/aceh-longsor-1/")
        self.assertIsNotNone(saved)
        self.assertEqual(saved.stage, "second_validate")
        self.assertEqual(saved.status, "auto_publish")

    def test_hydrates_first_validation_from_sqlite_when_missing_in_message(self) -> None:
        raw = _sample_post_dict(with_first_validation=False)
        post = PostPayload.model_validate(raw)
        self.repo.save_first_validate(
            post,
            FirstValidateResult(
                post_url=post.url,
                source=post.source,
                matched=True,
                reason="Passed 2A",
                evaluated_caption=True,
                evaluated_thumbnail=True,
                scores=FirstValidateScores(caption_actionable=0.87),
            ),
        )

        outcome = process_second_validate(
            json.dumps(raw).encode("utf-8"),
            config=self.cfg,
            repo=self.repo,
            osint_harness=self._mock_harness(),
            decision_client=self._mock_decision(),
        )
        self.assertTrue(outcome.ack)
        self.assertIsNotNone(outcome.core_payload)
        self.assertIsNotNone(outcome.core_payload.validations.first)
        self.assertTrue(outcome.core_payload.validations.first.matched)
        self.assertEqual(outcome.core_payload.validations.first.scores.caption_actionable, 0.87)

    def test_duplicate_second_validate_is_skipped(self) -> None:
        raw = json.dumps(_sample_post_dict()).encode("utf-8")
        harness = self._mock_harness()
        decision = self._mock_decision()

        out1 = process_second_validate(
            raw, config=self.cfg, repo=self.repo, osint_harness=harness, decision_client=decision
        )
        self.assertTrue(out1.ack)
        self.assertIsNotNone(out1.forwarded_payload)

        out2 = process_second_validate(
            raw, config=self.cfg, repo=self.repo, osint_harness=harness, decision_client=decision
        )
        self.assertTrue(out2.ack)
        self.assertEqual(out2.skipped_reason, "duplicate")
        self.assertIsNone(out2.forwarded_payload)
        self.assertEqual(harness.extract.call_count, 1)

    def test_agy_harness_error_nacks_with_requeue(self) -> None:
        harness = MagicMock(spec=OsintHarness)
        harness.extract.side_effect = AgyHarnessError("timeout")
        body = json.dumps(_sample_post_dict()).encode("utf-8")

        second_validate_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            repo=self.repo,
            osint_harness=harness,
            decision_client=self._mock_decision(),
        )
        self.ch.basic_nack.assert_called_once_with(77, requeue=True)
        self.ch.basic_publish.assert_not_called()

    def test_decision_api_transient_vs_permanent_error(self) -> None:
        body = json.dumps(_sample_post_dict()).encode("utf-8")
        client = MagicMock(spec=DecisionClient)
        client.evaluate.side_effect = DecisionAPIError("503", status_code=503, transient=True)

        out = process_second_validate(
            body, config=self.cfg, repo=self.repo, osint_harness=self._mock_harness(), decision_client=client
        )
        self.assertFalse(out.ack)
        self.assertTrue(out.requeue)

        client.evaluate.side_effect = DecisionAPIError("400", status_code=400, transient=False)
        out2 = process_second_validate(
            body, config=self.cfg, repo=self.repo, osint_harness=self._mock_harness(), decision_client=client
        )
        self.assertFalse(out2.ack)
        self.assertFalse(out2.requeue)

    def test_malformed_json_and_missing_url_ack_and_skip(self) -> None:
        harness = self._mock_harness()
        decision = self._mock_decision()

        out_bad = process_second_validate(
            b"{not valid json", config=self.cfg, repo=self.repo, osint_harness=harness, decision_client=decision
        )
        self.assertTrue(out_bad.ack)
        self.assertEqual(out_bad.skipped_reason, "malformed_json")

        out_no_url = process_second_validate(
            json.dumps({"source": "instagram", "url": ""}).encode("utf-8"),
            config=self.cfg,
            repo=self.repo,
            osint_harness=harness,
            decision_client=decision,
        )
        self.assertTrue(out_no_url.ack)
        self.assertEqual(out_no_url.skipped_reason, "missing_url")
        harness.extract.assert_not_called()

    def test_outdated_taken_at_rejected_before_osint_harness(self) -> None:
        ref_now = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
        raw_post = _sample_post_dict()
        raw_post["url"] = "https://instagram.com/p/old-2021-flood/"
        raw_post["taken_at"] = "2021-11-04T13:23:21+00:00"

        harness = self._mock_harness()
        decision = self._mock_decision()

        out = process_second_validate(
            json.dumps(raw_post).encode("utf-8"),
            config=self.cfg,
            repo=self.repo,
            osint_harness=harness,
            decision_client=decision,
            now=ref_now,
        )
        self.assertTrue(out.ack)
        self.assertEqual(out.skipped_reason, "outdated")
        self.assertIsNone(out.forwarded_payload)
        harness.extract.assert_not_called()
        decision.evaluate.assert_not_called()

        saved = self.repo.get_by_url("https://instagram.com/p/old-2021-flood/")
        self.assertIsNotNone(saved)
        self.assertEqual(saved.stage, "second_validate")
        self.assertEqual(saved.status, "reject")
        self.assertIn("Outdated", saved.reason)

    def test_outdated_osint_date_rejected_even_when_llm_marks_recent_and_taken_at_empty(self) -> None:
        ref_now = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
        raw_post = _sample_post_dict()
        raw_post["url"] = "https://instagram.com/p/empty-taken-at-old-event/"
        raw_post["taken_at"] = None

        # Simulate LLM returning an old verified date while mistakenly setting is_recent_incident=True
        old_extraction = _sample_extraction(date="2026-11-26", is_recent_incident=True)
        harness = self._mock_harness(extraction=old_extraction)
        decision = self._mock_decision()

        out = process_second_validate(
            json.dumps(raw_post).encode("utf-8"),
            config=self.cfg,
            repo=self.repo,
            osint_harness=harness,
            decision_client=decision,
            now=ref_now,
        )
        self.assertTrue(out.ack)
        self.assertIsNotNone(out.result)
        self.assertEqual(out.result.publishing_decision, "reject")
        self.assertFalse(out.result.is_recent_incident)
        self.assertIn("Outdated", out.result.decision_reason)

        saved = self.repo.get_by_url("https://instagram.com/p/empty-taken-at-old-event/")
        self.assertIsNotNone(saved)
        self.assertEqual(saved.status, "reject")


if __name__ == "__main__":
    unittest.main()
