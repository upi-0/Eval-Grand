from __future__ import annotations

import base64
import io
import json
import subprocess
import unittest
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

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
from services.ai.decision import (
    Box,
    Choice,
    DecisionAPIError,
    DecisionClient,
    DecisionResponse,
    ImageAsset,
    Noul,
    Score,
)
from services.ai.harness import AgyHarness
from services.ai.media import (
    MediaDownloadError,
    PreparedThumbnail,
    fetch_and_prepare_jev_image,
    upload_thumbnail_to_bob,
)
from services.ai.schemas import OsintExtractionResult, PostPayload, SecondValidateResult
from services.ai.scripts.first_validate import (
    callback as first_validate_callback,
    process_first_validate,
)
from services.ai.storage import InMemoryValidationRepository
from services.crawler.output import PostInformation


def _make_image_bytes(fmt: str = "PNG", size: tuple[int, int] = (512, 512)) -> bytes:
    img = Image.new("RGB", size, color=(120, 40, 200))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _make_config(require_location: bool = False) -> AIConfig:
    return AIConfig(
        rabbitmq=RabbitMQConfig(),
        decision=DecisionConfig(
            base_url="https://api.typesafe.ai",
            endpoint="systemone",
            api_key="test-key",
            model="jev-1.14",
            max_retries=2,
            retry_backoff=0.0,
        ),
        first_validate=FirstValidateCriteriaConfig(
            pilot_region="Kota Bandung",
            min_actionable=0.5,
            min_thumbnail_match=0.45,
            min_location_context=0.5,
            require_location_in_caption=require_location,
        ),
        storage=StorageConfig(bob_max_retries=2, bob_retry_backoff=0.0),
        agy=AgyConfig(binary="agy", model="gemini-pro", effort="medium", timeout_seconds=60),
    )


def _make_mp4_bytes(size: tuple[int, int] = (1080, 1920), duration: float = 2.0) -> bytes:
    w, h = size
    import tempfile

    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=True) as tmp:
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
                f"color=c=blue:s={w}x{h}:d={duration}",
                "-c:v",
                "mpeg4",
                "-pix_fmt",
                "yuv420p",
                tmp.name,
            ],
            check=True,
            capture_output=True,
        )
        return tmp.read()


def _mock_http_response(
    status_code: int = 200,
    json_body: dict | None = None,
    content: bytes = b"",
    headers: dict[str, str] | None = None,
) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.content = content
    resp.headers = dict(headers or {})
    resp.text = json.dumps(json_body) if json_body is not None else ""
    if json_body is not None:
        resp.json.return_value = json_body
    else:
        resp.json.side_effect = ValueError("No JSON")
    if status_code >= 400:
        resp.raise_for_status.side_effect = requests.HTTPError(f"HTTP {status_code}")
    else:
        resp.raise_for_status.return_value = None
    return resp


class TestDecisionClient(unittest.TestCase):
    def test_typesafe_endpoint_and_image_header_and_primitives(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {
                "id": "req-1",
                "model": "jev-1.14",
                "answers": {
                    "is_ok": {"type": "noul", "noul": 0.88},
                    "cat": {
                        "type": "choice",
                        "choice": "public_infrastructure",
                        "probabilities": {"public_infrastructure": 0.9, "not_actionable": 0.1},
                        "confidence": 0.9,
                    },
                    "sev": {"type": "score", "score": 2.5, "confidence": 0.8},
                    "loc": {"type": "box", "boxes": [{"x": 1, "y": 2, "w": 3, "h": 4}], "confidence": 0.7},
                },
                "usage": {"input_tokens": 100, "output_tokens": 12},
            },
        )
        cfg = DecisionConfig(base_url="https://api.typesafe.ai", endpoint="systemone", api_key="ts-key")
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)

        resp = client.evaluate(
            state={"caption": "Jalan rusak", "thumbnail": "thumb_01"},
            questions={
                "is_ok": Noul("Is actionable?"),
                "cat": Choice("Category?", {"public_infrastructure": "Road", "not_actionable": "Ad"}),
                "sev": Score("Severity?", criteria=["low", "med", "high"]),
                "loc": Box("Locate pothole in thumb_01"),
            },
            assets={"thumb_01": ImageAsset(format="jpg", data_base64="AAAA")},
        )

        called_url = session.post.call_args.args[0]
        called_headers = session.post.call_args.kwargs["headers"]
        self.assertEqual(called_url, "https://api.typesafe.ai/v1/systemone")
        self.assertEqual(called_headers["TypeSafe-Danger-Zone-Images"], "true")
        self.assertAlmostEqual(resp.get_noul("is_ok"), 0.88)
        self.assertEqual(resp.get_choice("cat").choice, "public_infrastructure")
        self.assertAlmostEqual(resp.get_score("sev").score, 2.5)
        self.assertEqual(len(resp.get_box("loc").boxes), 1)

    def test_openrouter_endpoint_without_assets_omits_image_header(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {"answers": {"result": {"type": "noul", "noul": 0.75}}},
        )
        cfg = DecisionConfig(
            base_url="https://openrouter.ai",
            endpoint="decisions",
            api_key="or-key",
            model="typesafe/jev-1.14",
        )
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)
        score = client.noul("Jalan rusak", "Is actionable?")

        self.assertAlmostEqual(score, 0.75)
        self.assertEqual(session.post.call_args.args[0], "https://openrouter.ai/api/alpha/decisions")
        self.assertNotIn("TypeSafe-Danger-Zone-Images", session.post.call_args.kwargs["headers"])

    def test_custom_baseurl_and_custom_endpoint_path(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {"answers": {"result": {"type": "noul", "noul": 0.91}}},
        )
        cfg = DecisionConfig(
            base_url="https://decision-proxy.internal/",
            endpoint="/v2/custom/decide",
            api_key="custom-key",
            model="custom-jev",
        )
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)
        score = client.noul("Jalan rusak", "Is actionable?")

        self.assertAlmostEqual(score, 0.91)
        self.assertEqual(session.post.call_args.args[0], "https://decision-proxy.internal/v2/custom/decide")

    def test_transient_retry_then_success_and_non_transient_400(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.side_effect = [
            _mock_http_response(503, {"error": "unavailable"}),
            _mock_http_response(200, {"answers": {"result": {"type": "noul", "noul": 0.6}}}),
        ]
        cfg = DecisionConfig(api_key="k", max_retries=2, retry_backoff=0.0)
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)
        self.assertAlmostEqual(client.noul("s", "q"), 0.6)
        self.assertEqual(session.post.call_count, 2)

        session.post.reset_mock(side_effect=True)
        session.post.return_value = _mock_http_response(400, {"error": "bad request"})
        with self.assertRaises(DecisionAPIError) as ctx:
            client.noul("s", "q")
        self.assertFalse(ctx.exception.transient)
        self.assertEqual(session.post.call_count, 1)

    def test_openai_decisions_endpoint_sends_input_image_base64_and_parses_list_answers(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {
                "model": "gpt-6-luna-decisions",
                "answers": [
                    {"name": "is_ok", "type": "predicate", "probability": 0.91},
                    {
                        "name": "cat",
                        "type": "choice",
                        "choice": "public_infrastructure",
                        "confidence": 0.96,
                        "probabilities": [
                            {"value": "public_infrastructure", "probability": 0.96},
                            {"value": "not_actionable", "probability": 0.04},
                        ],
                    },
                    {
                        "name": "sev",
                        "type": "score",
                        "score": 0.8,
                        "confidence": 0.75,
                    },
                ],
                "usage": {"input_tokens": 512, "output_tokens": 0},
            },
        )
        cfg = DecisionConfig(
            base_url="https://inference.samudracorp.web.id",
            endpoint="/v1/decisions",
            api_key="smdr-key",
            model="gpt-6-luna-decisions",
        )
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)

        resp = client.evaluate(
            state={"caption": "Jalan rusak", "thumbnail": "thumb_01"},
            questions={
                "is_ok": Noul("Is actionable?"),
                "cat": Choice("Category?", {"public_infrastructure": "Road", "not_actionable": "Ad"}),
                "sev": Score("Severity?", criteria=["low", "high"]),
            },
            assets={"thumb_01": ImageAsset(format="jpg", data_base64="AAAA")},
        )

        called_url = session.post.call_args.args[0]
        called_headers = session.post.call_args.kwargs["headers"]
        sent_json = session.post.call_args.kwargs["json"]
        self.assertEqual(called_url, "https://inference.samudracorp.web.id/v1/decisions")
        self.assertNotIn("TypeSafe-Danger-Zone-Images", called_headers)
        self.assertIn("input", sent_json)
        self.assertNotIn("assets", sent_json)
        content = sent_json["input"][0]["content"]
        self.assertEqual(content[0]["type"], "input_text")
        self.assertEqual(
            content[1],
            {"type": "input_image", "image_url": "data:image/jpeg;base64,AAAA"},
        )
        self.assertEqual(sent_json["questions"][0]["type"], "predicate")
        self.assertEqual(sent_json["questions"][0]["name"], "is_ok")
        self.assertEqual(sent_json["questions"][1]["choices"][0]["value"], "public_infrastructure")
        self.assertAlmostEqual(resp.get_noul("is_ok"), 0.91)
        self.assertEqual(resp.get_choice("cat").choice, "public_infrastructure")
        self.assertAlmostEqual(resp.get_choice("cat").probabilities["public_infrastructure"], 0.96)
        self.assertAlmostEqual(resp.get_score("sev").score, 0.8)
        self.assertIn("is_ok", resp.raw_answers_dict())

    def test_nanogpt_pplx_decider_sends_state_and_inline_resized_images(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {
                "model": "perplexity-ai/pplx-decider-v1.3",
                "answers": {
                    "is_ok": {"type": "noul", "noul": 0.87},
                    "cat": {
                        "type": "choice",
                        "choice": "public_infrastructure",
                        "scores": {
                            "public_infrastructure": 0.92,
                            "not_actionable": 0.08,
                        },
                    },
                },
                "usage": {"prompt_tokens": 128, "total_tokens": 128},
            },
        )
        cfg = DecisionConfig(
            base_url="https://api.nano-gpt.com",
            endpoint="/api/v1/decisions",
            api_key="nano-key",
            model="perplexity-ai/pplx-decider-v1.3",
        )
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)

        # Text-only: sends `state` as JSON object and `questions` as dict (no `input`).
        resp_text = client.evaluate(
            state={"caption": "Jalan rusak parah di Bandung"},
            questions={
                "is_ok": Noul("Is actionable?"),
                "cat": Choice("Category?", {"public_infrastructure": "Road", "not_actionable": "Ad"}),
            },
        )
        sent_text = session.post.call_args.kwargs["json"]
        self.assertEqual(session.post.call_args.args[0], "https://api.nano-gpt.com/api/v1/decisions")
        self.assertNotIn("input", sent_text)
        self.assertNotIn("assets", sent_text)
        self.assertNotIn("TypeSafe-Danger-Zone-Images", session.post.call_args.kwargs["headers"])
        self.assertEqual(sent_text["state"], {"caption": "Jalan rusak parah di Bandung"})
        self.assertEqual(sent_text["questions"]["is_ok"]["type"], "noul")
        self.assertAlmostEqual(resp_text.get_noul("is_ok"), 0.87)
        self.assertEqual(resp_text.get_choice("cat").choice, "public_infrastructure")
        self.assertAlmostEqual(resp_text.get_choice("cat").probabilities["public_infrastructure"], 0.92)
        self.assertEqual(resp_text.usage.input_tokens, 128)

        # With oversized image (1024x1024): sends `state` as JSON array with inline `image_url` <= 512x512.
        big_b64 = base64.b64encode(_make_image_bytes("JPEG", size=(1024, 1024))).decode("ascii")
        client.evaluate(
            state={"caption": "Jalan rusak", "thumbnail": "thumb_01"},
            questions={"is_ok": Noul("Is actionable?")},
            assets={"thumb_01": ImageAsset(format="jpg", data_base64=big_b64)},
        )
        sent_img = session.post.call_args.kwargs["json"]
        self.assertNotIn("input", sent_img)
        self.assertNotIn("assets", sent_img)
        self.assertNotIn("TypeSafe-Danger-Zone-Images", session.post.call_args.kwargs["headers"])
        self.assertIsInstance(sent_img["state"], list)
        self.assertEqual(len(sent_img["state"]), 2)
        self.assertEqual(json.loads(sent_img["state"][0]), {"caption": "Jalan rusak", "thumbnail": "thumb_01"})
        img_part = sent_img["state"][1]
        self.assertEqual(img_part["type"], "image_url")
        self.assertIn("image_url", img_part)
        data_uri = img_part["image_url"]["url"]
        self.assertTrue(data_uri.startswith("data:image/jpeg;base64,"))
        decoded = base64.b64decode(data_uri.split(",", 1)[1])
        with Image.open(io.BytesIO(decoded)) as out_img:
            self.assertLessEqual(out_img.size[0], 512)
            self.assertLessEqual(out_img.size[1], 512)

    def test_nanogpt_jev_114_uses_inline_image_url_not_typesafe_assets(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.post.return_value = _mock_http_response(
            200,
            {
                "model": "typesafe/jev-1.14-20261014",
                "answers": {"is_ok": {"type": "noul", "noul": 0.95}},
                "usage": {"input_tokens": 941, "output_tokens": 22},
            },
        )
        cfg = DecisionConfig(
            base_url="https://api.nano-gpt.com",
            endpoint="/api/v1/decisions",
            api_key="nano-key",
            model="typesafe/jev-1.14",
        )
        client = DecisionClient(config=cfg, session=session, sleep_fn=lambda _: None)

        img_b64 = base64.b64encode(_make_image_bytes("JPEG", size=(640, 480))).decode("ascii")
        resp = client.evaluate(
            state={"pilot_region": "Indonesia", "query": "#banjir", "alt_text": "Flooded street"},
            questions={"is_ok": Noul("Is actionable?")},
            assets={"thumb_01": ImageAsset(format="jpg", data_base64=img_b64)},
        )

        sent_json = session.post.call_args.kwargs["json"]
        sent_headers = session.post.call_args.kwargs["headers"]
        self.assertEqual(session.post.call_args.args[0], "https://api.nano-gpt.com/api/v1/decisions")
        self.assertNotIn("assets", sent_json)
        self.assertNotIn("input", sent_json)
        self.assertNotIn("TypeSafe-Danger-Zone-Images", sent_headers)
        self.assertIsInstance(sent_json["state"], list)
        self.assertEqual(sent_json["state"][1]["type"], "image_url")
        self.assertTrue(sent_json["state"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,"))
        self.assertAlmostEqual(resp.get_noul("is_ok"), 0.95)

    def test_first_validate_state_includes_metadata_query_and_alt_text(self) -> None:
        from services.ai.criteria import build_first_validate_state
        from services.ai.schemas import PostPayload

        post = PostPayload(
            url="https://www.instagram.com/p/DhCTN-3TXnw/",
            source="instagram:tags",
            caption=None,
            metadata={
                "query": "#banjir",
                "alt_text": "Photo shared by Info Sentul City tagging @radar_bogor",
            },
        )
        state = build_first_validate_state(post, pilot_region="Indonesia", asset_key="thumb_01")
        self.assertEqual(state["query"], "#banjir")
        self.assertEqual(state["alt_text"], "Photo shared by Info Sentul City tagging @radar_bogor")


class TestMediaAndStorage(unittest.TestCase):
    def test_png_and_webp_normalization(self) -> None:
        session = MagicMock(spec=requests.Session)
        session.get.return_value = _mock_http_response(200, content=_make_image_bytes("PNG"))
        prep_png = fetch_and_prepare_jev_image("https://cdn.example/img.png", session=session)
        self.assertEqual(prep_png.fmt, "png")
        self.assertEqual(prep_png.asset.format, "png")

        session.get.return_value = _mock_http_response(200, content=_make_image_bytes("WEBP"))
        prep_webp = fetch_and_prepare_jev_image("https://cdn.example/img.webp", session=session)
        self.assertEqual(prep_webp.fmt, "jpg")
        self.assertEqual(prep_webp.asset.format, "jpg")
        self.assertTrue(len(base64.b64decode(prep_webp.asset.data_base64)) > 0)

    def test_jev_image_dimension_normalization(self) -> None:
        session = MagicMock(spec=requests.Session)
        cases = [
            ((1080, 1920), (882, 1568)),   # Instagram Reel portrait -> downscale to max 1568
            ((2000, 2000), (1568, 1568)),  # Oversized square -> downscale to 1568x1568
            ((150, 150), (280, 280)),      # Undersized -> upscale to 280x280
            ((2000, 100), (1568, 280)),    # Extreme aspect ratio -> downscale + pad short side
            ((512, 512), (512, 512)),      # Valid size -> unchanged
        ]
        for orig_size, expected_size in cases:
            session.get.return_value = _mock_http_response(
                200, content=_make_image_bytes("JPEG", size=orig_size)
            )
            prep = fetch_and_prepare_jev_image("https://cdn.example/img.jpg", session=session)
            decoded = base64.b64decode(prep.asset.data_base64)
            with Image.open(io.BytesIO(decoded)) as out_img:
                self.assertEqual(out_img.size, expected_size, f"Failed for input size {orig_size}")
                self.assertGreaterEqual(out_img.width, 280)
                self.assertGreaterEqual(out_img.height, 280)
                self.assertLessEqual(out_img.width, 1568)
                self.assertLessEqual(out_img.height, 1568)

    def test_mp4_video_frame_extraction_and_short_video_fallback(self) -> None:
        session = MagicMock(spec=requests.Session)

        # 2s Instagram Reel-sized MP4 (1080x1920) -> extracts frame at 1s, downscaled to 882x1568
        mp4_reel = _make_mp4_bytes(size=(1080, 1920), duration=2.0)
        session.get.return_value = _mock_http_response(
            200, content=mp4_reel, headers={"Content-Type": "video/mp4"}
        )
        prep_reel = fetch_and_prepare_jev_image(
            "https://instagram.cdn.example/video.mp4?token=abc", session=session
        )
        self.assertEqual(prep_reel.fmt, "jpg")
        self.assertEqual(prep_reel.asset.format, "jpg")
        with Image.open(io.BytesIO(base64.b64decode(prep_reel.asset.data_base64))) as out_img:
            self.assertEqual(out_img.size, (882, 1568))

        # 0.3s short MP4 on extensionless URL -> seek 1s fails, falls back to 0s, upscaled to 280x280
        mp4_short = _make_mp4_bytes(size=(160, 160), duration=0.3)
        session.get.return_value = _mock_http_response(200, content=mp4_short)
        prep_short = fetch_and_prepare_jev_image(
            "https://instagram.cdn.example/media/12345", session=session
        )
        self.assertEqual(prep_short.fmt, "jpg")
        self.assertEqual(prep_short.asset.format, "jpg")
        with Image.open(io.BytesIO(base64.b64decode(prep_short.asset.data_base64))) as out_img:
            self.assertEqual(out_img.size, (280, 280))

    def test_upload_thumbnail_to_bob_passes_suffixed_key_and_retries(self) -> None:
        bob_instance = MagicMock()
        bob_instance.put.side_effect = [RuntimeError("temp"), "abc.jpg"]
        factory = MagicMock(return_value=bob_instance)

        key = upload_thumbnail_to_bob(
            b"bytes",
            "jpg",
            "instagram",
            max_retries=2,
            retry_backoff=0.0,
            bob_factory=factory,
            sleep_fn=lambda _: None,
        )
        self.assertEqual(key, "abc.jpg")
        factory.assert_called_with(dir="eg-dump/thumbnails/instagram")
        passed_key = bob_instance.put.call_args.kwargs["key"]
        self.assertTrue(passed_key.endswith(".jpg"))

    def test_in_memory_repository_crud(self) -> None:
        repo = InMemoryValidationRepository()
        post = PostPayload(source="instagram", url="https://ig/p/1", caption="Jalan rusak")
        from services.ai.schemas import FirstValidateResult

        res = FirstValidateResult(
            post_url="https://ig/p/1",
            source="instagram",
            matched=True,
            reason="ok",
            evaluated_caption=True,
            evaluated_thumbnail=False,
            thumbnail_bob="thumb.jpg",
        )
        saved = repo.save_first_validate(post, res)
        self.assertEqual(saved.status, "matched")
        self.assertTrue(repo.exists("https://ig/p/1"))
        self.assertEqual(len(repo.list_by_status("matched")), 1)

        updated = repo.update_second_validate(
            "https://ig/p/1",
            status="auto_publish",
            scores_or_result={"priority_score": 0.9},
        )
        self.assertIsNotNone(updated)
        self.assertEqual(updated.stage, "second_validate")
        self.assertTrue(repo.delete_by_url("https://ig/p/1"))
        self.assertFalse(repo.exists("https://ig/p/1"))
        repo.close()


class TestFirstValidateRouter(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = _make_config()
        self.repo = InMemoryValidationRepository()
        self.ch = MagicMock()
        self.method = SimpleNamespace(delivery_tag=42)
        self.props = SimpleNamespace()
        self.thumb = PreparedThumbnail(
            raw_bytes=_make_image_bytes("JPEG"),
            fmt="jpg",
            asset=ImageAsset(format="jpg", data_base64="AAAA"),
        )

    def tearDown(self) -> None:
        self.repo.close()

    def _matched_decision(self) -> DecisionResponse:
        return DecisionResponse.from_dict(
            {
                "answers": {
                    "thumbnail_matches_caption": {"type": "noul", "noul": 0.92},
                    "thumbnail_actionable": {"type": "noul", "noul": 0.85},
                    "caption_actionable": {"type": "noul", "noul": 0.90},
                    "caption_has_context_and_location": {"type": "noul", "noul": 0.80},
                    "complaint_category": {
                        "type": "choice",
                        "choice": "public_infrastructure",
                        "probabilities": {"public_infrastructure": 0.9, "not_actionable": 0.1},
                        "confidence": 0.9,
                    },
                }
            }
        )

    def _rejected_decision(self) -> DecisionResponse:
        return DecisionResponse.from_dict(
            {
                "answers": {
                    "thumbnail_matches_caption": {"type": "noul", "noul": 0.8},
                    "thumbnail_actionable": {"type": "noul", "noul": 0.1},
                    "caption_actionable": {"type": "noul", "noul": 0.1},
                    "caption_has_context_and_location": {"type": "noul", "noul": 0.1},
                    "complaint_category": {
                        "type": "choice",
                        "choice": "not_actionable",
                        "probabilities": {"not_actionable": 0.95},
                        "confidence": 0.95,
                    },
                }
            }
        )

    def test_happy_path_matched_uploads_bob_and_publishes_to_fulfill(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = self._matched_decision()
        upload_fn = MagicMock(return_value="bob-key-123.jpg")

        recent_taken_at = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        post = PostInformation(
            source="instagram",
            url="https://instagram.com/p/abc/",
            taken_at=recent_taken_at,
            caption="Jalan berlubang di Kecamatan Coblong",
            thumbnail_bob="https://cdn.example/img.jpg",
            metadata={"code": "abc"},
        )

        first_validate_callback(
            self.ch,
            self.method,
            self.props,
            json.dumps(asdict(post)).encode("utf-8"),
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=lambda _: self.thumb,
            upload_bob_fn=upload_fn,
        )

        upload_fn.assert_called_once()
        self.ch.basic_publish.assert_called_once()
        pub_kwargs = self.ch.basic_publish.call_args.kwargs
        self.assertEqual(pub_kwargs["exchange"], "crawler")
        self.assertEqual(pub_kwargs["routing_key"], "fulfill")
        forwarded = json.loads(pub_kwargs["body"])
        self.assertEqual(forwarded["thumbnail_bob"], "bob-key-123.jpg")
        self.assertTrue(forwarded["validations"]["first"]["matched"])
        self.assertNotIn("first_validate", forwarded.get("metadata") or {})
        self.ch.basic_ack.assert_called_once_with(42)

        stored = self.repo.get_by_url("https://instagram.com/p/abc/")
        self.assertIsNotNone(stored)
        self.assertEqual(stored.status, "matched")

    def test_rejected_post_skips_bob_and_fulfill_and_saves_rejected(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = self._rejected_decision()
        upload_fn = MagicMock()

        body = json.dumps(
            {
                "source": "instagram",
                "url": "https://instagram.com/p/promo/",
                "caption": "Diskon kopi 50% hari ini!",
                "thumbnail_bob": "https://cdn.example/promo.jpg",
            }
        ).encode("utf-8")

        first_validate_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=lambda _: self.thumb,
            upload_bob_fn=upload_fn,
        )

        upload_fn.assert_not_called()
        self.ch.basic_publish.assert_not_called()
        self.ch.basic_ack.assert_called_once_with(42)
        self.assertEqual(self.repo.get_by_url("https://instagram.com/p/promo/").status, "rejected")

    def test_duplicate_post_skips_jev_bob_and_publish(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = self._rejected_decision()
        body = json.dumps(
            {"source": "instagram", "url": "https://instagram.com/p/dup/", "caption": "Promo"}
        ).encode("utf-8")

        first_validate_callback(
            self.ch, self.method, self.props, body, config=self.cfg, repo=self.repo, decision_client=client
        )
        self.assertEqual(client.evaluate.call_count, 1)

        self.ch.reset_mock()
        first_validate_callback(
            self.ch, self.method, self.props, body, config=self.cfg, repo=self.repo, decision_client=client
        )
        self.assertEqual(client.evaluate.call_count, 1)
        self.ch.basic_publish.assert_not_called()
        self.ch.basic_ack.assert_called_once_with(42)

    def test_edge_case_missing_url_skips_early(self) -> None:
        client = MagicMock(spec=DecisionClient)
        body = json.dumps({"source": "instagram", "url": None, "caption": "Ada jalan rusak"}).encode("utf-8")
        first_validate_callback(
            self.ch, self.method, self.props, body, config=self.cfg, repo=self.repo, decision_client=client
        )
        client.evaluate.assert_not_called()
        self.ch.basic_ack.assert_called_once_with(42)

    def test_edge_case_both_caption_and_thumbnail_empty_short_circuits_rejected(self) -> None:
        client = MagicMock(spec=DecisionClient)
        body = json.dumps(
            {"source": None, "url": "https://instagram.com/p/empty/", "caption": None, "thumbnail_bob": None}
        ).encode("utf-8")
        first_validate_callback(
            self.ch, self.method, self.props, body, config=self.cfg, repo=self.repo, decision_client=client
        )
        client.evaluate.assert_not_called()
        self.ch.basic_publish.assert_not_called()
        self.ch.basic_ack.assert_called_once_with(42)
        stored = self.repo.get_by_url("https://instagram.com/p/empty/")
        self.assertEqual(stored.status, "rejected")
        self.assertEqual(stored.source, "unknown")

    def test_edge_case_caption_none_thumbnail_only(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "answers": {
                    "thumbnail_actionable": {"type": "noul", "noul": 0.88},
                    "complaint_category": {
                        "type": "choice",
                        "choice": "public_infrastructure",
                        "probabilities": {"public_infrastructure": 0.9},
                        "confidence": 0.9,
                    },
                }
            }
        )
        upload_fn = MagicMock(return_value="only-thumb.jpg")
        body = json.dumps(
            {
                "source": None,
                "url": "https://instagram.com/p/thumbonly/",
                "caption": None,
                "thumbnail_bob": "https://cdn.example/pothole.jpg",
                "metadata": None,
            }
        ).encode("utf-8")

        first_validate_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=lambda _: self.thumb,
            upload_bob_fn=upload_fn,
        )
        asked_keys = set(client.evaluate.call_args.kwargs["questions"].keys())
        self.assertEqual(asked_keys, {"thumbnail_actionable", "complaint_category"})
        upload_fn.assert_called_once()
        forwarded = json.loads(self.ch.basic_publish.call_args.kwargs["body"])
        self.assertEqual(forwarded["source"], "unknown")
        self.assertEqual(forwarded["thumbnail_bob"], "only-thumb.jpg")

    def test_edge_case_thumbnail_download_failure_falls_back_to_caption_only(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "answers": {
                    "caption_actionable": {"type": "noul", "noul": 0.85},
                    "caption_has_context_and_location": {"type": "noul", "noul": 0.75},
                    "complaint_category": {
                        "type": "choice",
                        "choice": "public_service",
                        "probabilities": {"public_service": 0.85},
                        "confidence": 0.85,
                    },
                }
            }
        )
        upload_fn = MagicMock()

        def failing_fetch(_url: str) -> PreparedThumbnail:
            raise MediaDownloadError("404 expired")

        body = json.dumps(
            {
                "source": "instagram",
                "url": "https://instagram.com/p/fallback/",
                "caption": "Layanan puskesmas Kecamatan Sukajadi tutup jam 10 pagi",
                "thumbnail_bob": "https://cdn.example/expired.jpg",
            }
        ).encode("utf-8")

        first_validate_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=failing_fetch,
            upload_bob_fn=upload_fn,
        )
        self.assertIsNone(client.evaluate.call_args.kwargs["assets"])
        upload_fn.assert_not_called()
        forwarded = json.loads(self.ch.basic_publish.call_args.kwargs["body"])
        self.assertIsNone(forwarded["thumbnail_bob"])
        self.ch.basic_ack.assert_called_once_with(42)

    def test_transient_jev_failure_nacks_with_requeue_and_does_not_save_db(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.side_effect = DecisionAPIError("503", status_code=503, transient=True)
        body = json.dumps(
            {"source": "instagram", "url": "https://instagram.com/p/transient/", "caption": "Jalan rusak"}
        ).encode("utf-8")

        first_validate_callback(
            self.ch, self.method, self.props, body, config=self.cfg, repo=self.repo, decision_client=client
        )
        self.ch.basic_nack.assert_called_once_with(42, requeue=True)
        self.assertFalse(self.repo.exists("https://instagram.com/p/transient/"))

    def test_outdated_taken_at_rejected_before_jev_and_bob(self) -> None:
        client = MagicMock(spec=DecisionClient)
        fetch_fn = MagicMock()
        upload_fn = MagicMock()
        now = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)

        # 4 days old (> max 3 days) -> rejected immediately
        old_body = json.dumps(
            {
                "source": "instagram",
                "url": "https://instagram.com/p/old-post/",
                "taken_at": "2026-12-13T10:00:00+00:00",
                "caption": "Banjir parah di Jalan Sudirman",
                "thumbnail_bob": "https://cdn.example/flood.jpg",
            }
        ).encode("utf-8")

        outcome = process_first_validate(
            old_body,
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=fetch_fn,
            upload_bob_fn=upload_fn,
            now=now,
        )
        self.assertTrue(outcome.ack)
        self.assertIsNone(outcome.forwarded_payload)
        self.assertIsNotNone(outcome.result)
        self.assertFalse(outcome.result.matched)
        self.assertIn("Outdated", outcome.result.reason)
        client.evaluate.assert_not_called()
        fetch_fn.assert_not_called()
        upload_fn.assert_not_called()

        stored = self.repo.get_by_url("https://instagram.com/p/old-post/")
        self.assertIsNotNone(stored)
        self.assertEqual(stored.status, "rejected")

        # Exactly 3 days old -> still allowed to proceed
        client.evaluate.return_value = self._matched_decision()
        upload_fn.return_value = "bob-3d.jpg"
        border_body = json.dumps(
            {
                "source": "instagram",
                "url": "https://instagram.com/p/three-days-old/",
                "taken_at": "2026-12-14T00:00:00+00:00",
                "caption": "Jalan rusak parah di Coblong",
                "thumbnail_bob": "https://cdn.example/road.jpg",
            }
        ).encode("utf-8")
        outcome_ok = process_first_validate(
            border_body,
            config=self.cfg,
            repo=self.repo,
            decision_client=client,
            fetch_image_fn=lambda _: self.thumb,
            upload_bob_fn=upload_fn,
            now=now,
        )
        self.assertTrue(outcome_ok.ack)
        self.assertIsNotNone(outcome_ok.forwarded_payload)
        self.assertTrue(outcome_ok.result.matched)


class TestAgyHarness(unittest.TestCase):
    def test_build_command_and_validate_osint_extraction_result(self) -> None:
        sample = {
            "date": "2026-02-14",
            "location": {
                "kecamatan": "Coblong",
                "provinsi": "Jawa Barat",
                "jalan": "Jalan Ir. H. Djuanda",
            },
            "authorities": [
                {
                    "name": "Dinas Bina Marga",
                    "score": "high",
                    "confidence": "high",
                    "response": "Tim perbaikan jalan telah dijadwalkan turun ke lokasi.",
                    "source": ["https://bandung.go.id/berita/perbaikan-jalan"],
                }
            ],
            "context": "Jalan berlubang membahayakan pengendara di Kecamatan Coblong, Jawa Barat.",
            "category": ["Kerusakan Infrastruktur"],
            "confidence": "high",
            "sources": ["https://bandung.go.id/berita/perbaikan-jalan"],
            "is_recent_incident": True,
            "is_genuine_complaint": True,
            "sensitivity_tier": "public_service",
        }
        fake_proc = subprocess.CompletedProcess(
            args=["agy"], returncode=0, stdout=json.dumps(sample), stderr=""
        )
        runner = MagicMock(return_value=fake_proc)
        harness = AgyHarness(
            config=AgyConfig(
                binary="agy",
                agent="osint-extractor",
                mode="auto",
                model="gemini-pro",
                effort="medium",
                timeout_seconds=90,
            ),
            runner=runner,
        )

        res = harness.run("Validate this post", response_model=OsintExtractionResult)
        cmd = runner.call_args.args[0]
        self.assertEqual(cmd[:5], ["agy", "-p", "Validate this post", "--output-format", "json"])
        self.assertIn("--agent", cmd)
        self.assertIn("osint-extractor", cmd)
        self.assertIn("--mode", cmd)
        self.assertIn("--json-schema", cmd)
        self.assertIn("--print-timeout", cmd)
        self.assertIsInstance(res.parsed, OsintExtractionResult)
        self.assertEqual(res.parsed.authorities[0].name, "Dinas Bina Marga")
        self.assertEqual(res.parsed.authorities[0].score, "high")
        self.assertEqual(res.parsed.authorities[0].confidence, "high")
        self.assertIsNotNone(res.parsed.authorities[0].response)


if __name__ == "__main__":
    unittest.main()
