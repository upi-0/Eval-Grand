from __future__ import annotations

import io
import json
import random
import subprocess
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path
from unittest.mock import MagicMock, patch

import requests
from PIL import Image

from services.ai.config import (
    AIConfig,
    AgyConfig,
    DecisionConfig,
    FirstValidateCriteriaConfig,
    RabbitMQConfig,
    StorageConfig,
)
from services.ai.decision import DecisionClient, DecisionResponse
from services.ai.harness import OsintHarness, OsintHarnessOutput
from services.ai.schemas import (
    AuthorityInfo,
    LocationInfo,
    OsintExtractionResult,
    OsintMetadata,
    PostPayload,
)
from services.ai.scripts.second_validate import callback as second_validate_callback
from services.ai.storage import ValidationRepository
from services.crawler.config import FulfillConfig
from services.crawler.frames import (
    FrameExtractionError,
    FrameUploadError,
    ResolvedThumbnail,
    extract_video_frame,
    extract_video_frames,
    pick_random_timestamps,
    probe_video_duration,
    resolve_thumbnail_frame,
    upload_image_to_bob,
)
from services.crawler.ocr import OCREngine, OCRError
from services.crawler.output import PostComment, PostInformation
from services.crawler.scripts.fulfill import callback as fulfill_callback
from services.crawler.scripts.fulfill import process_fulfill
from services.crawler.ytdlp import (
    YtDlpError,
    YtDlpResult,
    YtDlpVideoStream,
    fetch_post_info,
)


def _make_image_bytes(fmt: str = "JPEG", size: tuple[int, int] = (320, 240)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=(20, 120, 220))
    img.save(buf, format=fmt)
    return buf.getvalue()


def _make_synthetic_mp4(path: Path, duration: int = 4) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"color=c=navy:s=320x240:d={duration}",
            "-c:v",
            "mpeg4",
            "-pix_fmt",
            "yuv420p",
            str(path),
        ],
        check=True,
        capture_output=True,
    )


def _mock_http_response(status_code: int = 200, content: bytes = b"") -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.content = content
    if status_code >= 400:
        resp.raise_for_status.side_effect = requests.HTTPError(f"HTTP {status_code}")
    else:
        resp.raise_for_status.return_value = None
    return resp


class TestYtDlpModule(unittest.TestCase):
    def test_fetch_post_info_cli_flags_and_errors(self) -> None:
        sample = {
            "id": "abc123",
            "title": "Sample",
            "description": "Caption text",
            "thumbnail": "https://cdn.example/thumb.jpg",
            "formats": [],
            "comments": [],
        }

        with patch("services.crawler.ytdlp.subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(returncode=0, stdout=json.dumps(sample), stderr="")
            res = fetch_post_info("https://instagram.com/p/abc123/")
            cmd = mock_run.call_args.args[0]
            self.assertIn("-J", cmd)
            self.assertIn("--write-comments", cmd)
            self.assertNotIn("--cookies", cmd)
            self.assertNotIn("--proxy", cmd)
            self.assertFalse(res.is_video)
            self.assertEqual(res.post_id, "abc123")

            fetch_post_info(
                "https://instagram.com/p/abc123/",
                cookies_file="/tmp/cookies.txt",
                proxy="http://127.0.0.1:8080",
            )
            cmd_auth = mock_run.call_args.args[0]
            self.assertIn("--cookies", cmd_auth)
            self.assertIn("/tmp/cookies.txt", cmd_auth)
            self.assertIn("--proxy", cmd_auth)
            self.assertIn("http://127.0.0.1:8080", cmd_auth)

            mock_run.return_value = MagicMock(returncode=1, stdout="", stderr="ERROR: login required")
            with self.assertRaises(YtDlpError):
                fetch_post_info("https://instagram.com/p/abc123/")

            mock_run.side_effect = subprocess.TimeoutExpired(cmd="yt-dlp", timeout=5)
            with self.assertRaises(YtDlpError):
                fetch_post_info("https://instagram.com/p/abc123/", timeout=5)


class TestOCRModule(unittest.TestCase):
    def test_extract_text_joins_multiline_and_handles_empty(self) -> None:
        img_bytes = _make_image_bytes("PNG")
        backend = MagicMock(
            return_value=(
                [
                    ([[0, 0], [10, 0], [10, 10], [0, 10]], "Jalan Rusak", 0.99),
                    ([[0, 20], [10, 20], [10, 30], [0, 30]], "  ", 0.50),
                    ([[0, 40], [10, 40], [10, 50], [0, 50]], "Kecamatan Coblong", 0.98),
                ],
                [0.01, 0.01, 0.01],
            )
        )
        engine = OCREngine(backend_factory=lambda: backend)
        self.assertEqual(engine.extract_text(img_bytes), "Jalan Rusak\nKecamatan Coblong")

        backend.return_value = (None, None)
        self.assertIsNone(engine.extract_text(img_bytes))
        self.assertIsNone(engine.extract_text(b""))

    def test_extract_text_raises_on_corrupt_bytes(self) -> None:
        engine = OCREngine(backend_factory=lambda: MagicMock())
        with self.assertRaises(OCRError):
            engine.extract_text(b"not-a-valid-image")


class TestFramesModule(unittest.TestCase):
    def test_probe_and_extract_from_synthetic_mp4(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            video_path = Path(tmpdir) / "sample.mp4"
            _make_synthetic_mp4(video_path, duration=4)

            duration = probe_video_duration(
                str(video_path),
                headers={"User-Agent": "TestAgent"},
            )
            self.assertIsNotNone(duration)
            self.assertGreater(duration, 3.0)

            timestamps = pick_random_timestamps(duration, count=2, rng=random.Random(42))
            self.assertEqual(len(timestamps), 2)
            self.assertNotEqual(timestamps[0], timestamps[1])
            self.assertGreaterEqual(timestamps[0], duration * 0.1)
            self.assertLessEqual(timestamps[1], duration * 0.9)

            frames = extract_video_frames(
                str(video_path),
                timestamps=timestamps,
                headers={"User-Agent": "TestAgent"},
            )
            self.assertEqual(len(frames), 2)
            for raw_frame in frames:
                with Image.open(io.BytesIO(raw_frame)) as img:
                    self.assertEqual(img.format, "JPEG")
                    self.assertEqual(img.size, (320, 240))

            single = extract_video_frame(str(video_path), seek_seconds=1.0)
            self.assertGreater(len(single), 0)

    def test_pick_random_timestamps_fallback_when_duration_unknown(self) -> None:
        self.assertEqual(pick_random_timestamps(None, count=2), [1.0, 3.0])
        self.assertEqual(pick_random_timestamps(0.0, count=1), [1.0])
        self.assertEqual(pick_random_timestamps(10.0, count=0), [])

    def test_upload_image_to_bob_retry_and_exhaustion(self) -> None:
        bob_instance = MagicMock()
        bob_instance.put.side_effect = [
            RuntimeError("transient"),
            "eg-dump/frames/instagram:tags/frame-123.jpg",
        ]
        bob_factory = MagicMock(return_value=bob_instance)

        key = upload_image_to_bob(
            b"img",
            "jpg",
            "instagram:tags",
            subdir="frames",
            max_retries=2,
            retry_backoff=0.0,
            bob_factory=bob_factory,
            sleep_fn=lambda _: None,
        )
        self.assertEqual(key, "eg-dump/frames/instagram:tags/frame-123.jpg")
        bob_factory.assert_called_with(dir="eg-dump/frames/instagram:tags")
        called_key = bob_instance.put.call_args.kwargs["key"]
        self.assertTrue(called_key.endswith(".jpg"))

        failing_bob = MagicMock()
        failing_bob.put.side_effect = RuntimeError("down")
        with self.assertRaises(FrameUploadError):
            upload_image_to_bob(
                b"img",
                "jpg",
                "instagram",
                max_retries=1,
                retry_backoff=0.0,
                bob_factory=MagicMock(return_value=failing_bob),
                sleep_fn=lambda _: None,
            )

    def test_resolve_thumbnail_reuses_existing_bob_key_or_uploads_fallback(self) -> None:
        img_bytes = _make_image_bytes("JPEG")
        session = MagicMock(spec=requests.Session)
        session.get.return_value = _mock_http_response(200, content=img_bytes)

        bob_instance = MagicMock()
        bob_instance.get.return_value = "https://huggingface.co/buckets/repo/resolve/eg-dump/thumbnails/instagram/thumb-1.jpg"
        bob_factory = MagicMock(return_value=bob_instance)

        reused = resolve_thumbnail_frame(
            thumbnail_bob="eg-dump/thumbnails/instagram/thumb-1.jpg",
            source="instagram",
            bob_factory=bob_factory,
            session=session,
        )
        self.assertIsNotNone(reused)
        self.assertEqual(reused.bob_key, "eg-dump/thumbnails/instagram/thumb-1.jpg")
        self.assertFalse(reused.uploaded)
        bob_factory.assert_called_once_with()
        bob_instance.get.assert_called_once_with("eg-dump/thumbnails/instagram/thumb-1.jpg")
        bob_instance.put.assert_not_called()

        bob_instance.put.return_value = "eg-dump/thumbnails/instagram/uploaded-thumb.jpg"
        uploaded = resolve_thumbnail_frame(
            thumbnail_bob=None,
            source="instagram",
            yt_dlp_thumbnail_url="https://cdn.example/thumb.jpg",
            bob_factory=bob_factory,
            session=session,
            sleep_fn=lambda _: None,
        )
        self.assertIsNotNone(uploaded)
        self.assertEqual(uploaded.bob_key, "eg-dump/thumbnails/instagram/uploaded-thumb.jpg")
        self.assertTrue(uploaded.uploaded)
        bob_factory.assert_called_with(dir="eg-dump/thumbnails/instagram")


class TestFulfillConsumer(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = FulfillConfig(
            max_comments=50,
            max_frames=3,
            bob_max_retries=1,
            bob_retry_backoff=0.0,
            ai_exchange="ai",
            second_validate_routing_key="second_validate",
        )
        self.ch = MagicMock()
        self.method = MagicMock(delivery_tag=99)
        self.props = MagicMock()
        self.thumb_bytes = _make_image_bytes("JPEG")

    def _video_yt_result(self) -> YtDlpResult:
        return YtDlpResult(
            post_id="post-999",
            webpage_url="https://www.instagram.com/reel/abc/",
            title="Video by warga",
            description="Jalan berlubang parah #bandung #jalanrusak",
            uploader="Warga Bandung",
            uploader_id="12345",
            channel="wargabdg",
            taken_at="2026-12-10T08:00:00+00:00",
            like_count=120,
            comment_count=2,
            duration=None,
            thumbnail_url="https://cdn.example/thumb.jpg",
            http_headers={"User-Agent": "yt-dlp"},
            is_video=True,
            video_stream=YtDlpVideoStream(
                url="https://cdn.example/video.mp4",
                http_headers={"User-Agent": "yt-dlp"},
                width=1080,
                height=1920,
                ext="mp4",
            ),
            comments=[
                PostComment(
                    post_id="post-999",
                    text="Sudah 3 bulan belum diperbaiki",
                    author="budi",
                    author_id="77",
                    timestamp="2026-12-10T09:00:00+00:00",
                    like_count=5,
                )
            ],
            raw={"id": "post-999"},
        )

    def test_video_happy_path_and_second_validate_round_trip(self) -> None:
        incoming = PostInformation(
            source="instagram:tags",
            url="https://www.instagram.com/reel/abc/",
            taken_at="",
            caption="",
            thumbnail_bob="existing-thumb.jpg",
            validations={
                "first": {
                    "matched": True,
                    "reason": "Passed 2A First Validate criteria",
                    "evaluated_caption": True,
                    "evaluated_thumbnail": True,
                    "scores": {"caption_actionable": 0.9},
                }
            },
        )

        ocr_outputs = iter(["Teks Thumbnail", "Teks Frame 1", "Teks Frame 2"])
        uploaded_keys = iter(["frame-1.jpg", "frame-2.jpg"])

        fulfill_callback(
            self.ch,
            self.method,
            self.props,
            json.dumps(asdict(incoming)).encode("utf-8"),
            config=self.cfg,
            fetch_info_fn=lambda *a, **kw: self._video_yt_result(),
            resolve_thumb_fn=lambda **kw: ResolvedThumbnail(
                bob_key="existing-thumb.jpg",
                image_bytes=self.thumb_bytes,
                uploaded=False,
            ),
            probe_duration_fn=lambda *a, **kw: 12.0,
            extract_frames_fn=lambda *a, **kw: [self.thumb_bytes, self.thumb_bytes],
            upload_frame_fn=lambda *a, **kw: next(uploaded_keys),
            ocr_fn=lambda _: next(ocr_outputs),
            rng=random.Random(7),
        )

        self.ch.exchange_declare.assert_called_once_with(
            exchange="ai", exchange_type="direct", durable=True
        )
        self.ch.basic_publish.assert_called_once()
        pub_kwargs = self.ch.basic_publish.call_args.kwargs
        self.assertEqual(pub_kwargs["exchange"], "ai")
        self.assertEqual(pub_kwargs["routing_key"], "second_validate")
        self.ch.basic_ack.assert_called_once_with(99)

        forwarded = json.loads(pub_kwargs["body"])
        self.assertTrue(forwarded["looked_up"])
        self.assertEqual(forwarded["caption"], "Jalan berlubang parah #bandung #jalanrusak")
        self.assertEqual(forwarded["taken_at"], "2026-12-10T08:00:00+00:00")
        self.assertEqual(forwarded["followed_tags"], ["#bandung", "#jalanrusak"])
        self.assertEqual(forwarded["validations"]["first"]["matched"], True)
        self.assertEqual(len(forwarded["data"]["thumbnail_frames"]), 3)
        self.assertEqual(
            [f["frame_bob"] for f in forwarded["data"]["thumbnail_frames"]],
            ["existing-thumb.jpg", "frame-1.jpg", "frame-2.jpg"],
        )
        self.assertEqual(
            [f["context"] for f in forwarded["data"]["thumbnail_frames"]],
            ["Teks Thumbnail", "Teks Frame 1", "Teks Frame 2"],
        )
        self.assertEqual(forwarded["data"]["media_type"], "video")
        self.assertEqual(forwarded["data"]["duration"], 12.0)
        self.assertEqual(forwarded["data"]["uploader"], "Warga Bandung")
        self.assertEqual(len(forwarded["data"]["comments"]), 1)

        # Round-trip compatibility with Pilar 2B schema & callback
        validated = PostPayload.model_validate(forwarded)
        self.assertEqual(validated.data.uploader, "Warga Bandung")
        self.assertEqual(validated.data.comments[0].author, "budi")
        self.assertEqual(validated.data.thumbnail_frames[1].context, "Teks Frame 1")

        ai_cfg = AIConfig(
            rabbitmq=RabbitMQConfig(),
            decision=DecisionConfig(api_key="test-key", model="jev-1.14"),
            first_validate=FirstValidateCriteriaConfig(pilot_region="Kota Bandung"),
            storage=StorageConfig(db_path=":memory:"),
            agy=AgyConfig(model="gemini-4-hydrogen-medium", agent="osint-extractor"),
        )
        ai_repo = ValidationRepository(db_path=":memory:")
        mock_harness = MagicMock(spec=OsintHarness)
        mock_harness.extract.return_value = OsintHarnessOutput(
            extraction=OsintExtractionResult(
                date="2026-12-10",
                location=LocationInfo(
                    kecamatan="Coblong",
                    provinsi="Jawa Barat",
                    jalan="Jalan Ir. H. Djuanda",
                ),
                authorities=[
                    AuthorityInfo(
                        name="Dinas Bina Marga Kota Bandung",
                        score="high",
                        confidence="high",
                        response=None,
                        source=[],
                    )
                ],
                context="Jalan berlubang parah dilaporkan warga di wilayah Kecamatan Coblong.",
                category=["Kerusakan Infrastruktur"],
                confidence="high",
                sources=["https://bandung.go.id/contoh"],
                is_recent_incident=True,
                is_genuine_complaint=True,
                sensitivity_tier="public_service",
            ),
            metadata=OsintMetadata(
                model="gemini-4-hydrogen-medium",
                agent="osint-extractor",
                executed_at="2026-12-15T01:00:00+00:00",
                duration_seconds=3.5,
                images_inspected=3,
                comments_inspected=1,
            ),
            clean_json_path=Path("/tmp/clean.json"),
        )
        mock_decision = MagicMock(spec=DecisionClient)
        mock_decision.evaluate.return_value = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "urgency_impact": {"type": "noul", "noul": 0.85},
                    "evidence_completeness": {"type": "noul", "noul": 0.9},
                },
            }
        )

        sv_ch = MagicMock()
        second_validate_callback(
            sv_ch,
            MagicMock(delivery_tag=101),
            MagicMock(),
            pub_kwargs["body"].encode("utf-8"),
            config=ai_cfg,
            repo=ai_repo,
            osint_harness=mock_harness,
            decision_client=mock_decision,
        )
        sv_ch.basic_ack.assert_called_once_with(101)
        sv_ch.basic_publish.assert_called_once()
        core_body = json.loads(sv_ch.basic_publish.call_args.kwargs["body"])
        self.assertEqual(set(core_body.keys()), {"post", "validations", "osint"})
        self.assertTrue(core_body["validations"]["first"]["matched"])
        self.assertEqual(core_body["validations"]["second"]["publishing_decision"], "auto_publish")
        self.assertNotIn("validations", core_body["post"])
        ai_repo.close()

    def test_hybrid_fallback_on_ytdlp_error(self) -> None:
        incoming = {
            "source": "instagram",
            "url": "https://www.instagram.com/p/photo123/",
            "taken_at": "2026-12-12T10:00:00Z",
            "caption": "Lampu jalan mati #bandung",
            "thumbnail_bob": "thumb-photo.jpg",
            "metadata": {"username": "pelapor1", "like_count": 15},
        }

        def _fail_ytdlp(*args, **kwargs):
            raise YtDlpError("no video formats found")

        outcome = process_fulfill(
            json.dumps(incoming).encode("utf-8"),
            config=self.cfg,
            fetch_info_fn=_fail_ytdlp,
            resolve_thumb_fn=lambda **kw: ResolvedThumbnail(
                bob_key="thumb-photo.jpg",
                image_bytes=self.thumb_bytes,
                uploaded=False,
            ),
            ocr_fn=lambda _: "Lampu PJU Padam",
        )

        self.assertTrue(outcome.ack)
        self.assertIsNotNone(outcome.forwarded_payload)
        payload = outcome.forwarded_payload
        self.assertTrue(payload["looked_up"])
        self.assertEqual(payload["data"]["media_type"], "photo")
        self.assertEqual(len(payload["data"]["thumbnail_frames"]), 1)
        self.assertEqual(payload["data"]["thumbnail_frames"][0]["context"], "Lampu PJU Padam")
        self.assertEqual(payload["data"]["uploader"], "pelapor1")
        self.assertEqual(payload["data"]["like_count"], 15)

    def test_malformed_json_and_missing_url_skip_and_ack(self) -> None:
        bad = process_fulfill(b"{not-json", config=self.cfg)
        self.assertTrue(bad.ack)
        self.assertIsNone(bad.forwarded_payload)
        self.assertEqual(bad.skipped_reason, "malformed_json")

        missing = process_fulfill(json.dumps({"source": "instagram", "url": ""}), config=self.cfg)
        self.assertTrue(missing.ack)
        self.assertIsNone(missing.forwarded_payload)
        self.assertEqual(missing.skipped_reason, "missing_url")

    def test_bob_upload_failure_requeues_without_publishing(self) -> None:
        incoming = {
            "source": "instagram",
            "url": "https://www.instagram.com/reel/requeue/",
            "caption": "Banjir di jalan",
            "thumbnail_bob": "existing-thumb.jpg",
        }

        def _fail_upload(*args, **kwargs):
            raise FrameUploadError("HF bucket timeout")

        fulfill_callback(
            self.ch,
            self.method,
            self.props,
            json.dumps(incoming).encode("utf-8"),
            config=self.cfg,
            fetch_info_fn=lambda *a, **kw: self._video_yt_result(),
            resolve_thumb_fn=lambda **kw: ResolvedThumbnail(
                bob_key="existing-thumb.jpg",
                image_bytes=self.thumb_bytes,
                uploaded=False,
            ),
            probe_duration_fn=lambda *a, **kw: 10.0,
            extract_frames_fn=lambda *a, **kw: [self.thumb_bytes],
            upload_frame_fn=_fail_upload,
            ocr_fn=lambda _: "ok",
        )

        self.ch.basic_publish.assert_not_called()
        self.ch.basic_nack.assert_called_once_with(99, requeue=True)


if __name__ == "__main__":
    unittest.main()
