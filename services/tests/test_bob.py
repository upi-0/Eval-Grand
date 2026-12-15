from __future__ import annotations

import os
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import MagicMock, patch

from huggingface_hub.errors import BucketNotFoundError

from services.bob import BlockObject


class TestBlockObjectKeys(unittest.TestCase):
    def setUp(self) -> None:
        self._env_patch = patch.dict(
            os.environ,
            {"HF_REPO": "org/test-bucket", "HF_TOKEN": "hf_test_token"},
            clear=False,
        )
        self._env_patch.start()

        self._api_patch = patch("services.bob.HfApi")
        mock_hf_api_cls = self._api_patch.start()
        self.mock_api = MagicMock()
        mock_hf_api_cls.return_value = self.mock_api

    def tearDown(self) -> None:
        self._api_patch.stop()
        self._env_patch.stop()

    def test_put_str_returns_dir_uuid_txt(self) -> None:
        fixed_uuid = uuid.UUID("11111111-2222-3333-4444-555555555555")
        bob = BlockObject(dir="eg-dump/html/instagram")

        with patch("services.bob.uuid.uuid4", return_value=fixed_uuid):
            key = bob.put("<html>ok</html>")

        expected = f"eg-dump/html/instagram/{fixed_uuid}.txt"
        self.assertEqual(key, expected)
        self.mock_api.batch_bucket_files.assert_called_once_with(
            bucket_id="org/test-bucket",
            add=[(b"<html>ok</html>", expected)],
            token="hf_test_token",
        )

    def test_put_bytes_with_custom_key_and_no_double_prefix(self) -> None:
        bob = BlockObject(dir="eg-dump/thumbnails/instagram")

        key1 = bob.put(b"img-bytes", key="thumb-1.jpg")
        self.assertEqual(key1, "eg-dump/thumbnails/instagram/thumb-1.jpg")

        key2 = bob.put(b"img-bytes", key="eg-dump/thumbnails/instagram/thumb-2.jpg")
        self.assertEqual(key2, "eg-dump/thumbnails/instagram/thumb-2.jpg")

        key3 = bob.put(b"img-bytes", key="/thumb-3")
        self.assertEqual(key3, "eg-dump/thumbnails/instagram/thumb-3.bin")

    def test_put_with_empty_dir_and_blank_key(self) -> None:
        fixed_uuid = uuid.UUID("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
        bob = BlockObject(dir="")

        with patch("services.bob.uuid.uuid4", return_value=fixed_uuid):
            key = bob.put("hello", key="   /  ")

        self.assertEqual(key, f"{fixed_uuid}.txt")

    def test_put_file_local_returns_full_key(self) -> None:
        fixed_uuid = uuid.UUID("22222222-3333-4444-5555-666666666666")
        bob = BlockObject(dir="eg-dump/frames/tiktok")

        with tempfile.TemporaryDirectory() as tmpdir:
            local_file = Path(tmpdir) / "sample.png"
            local_file.write_bytes(b"\x89PNG")

            with patch("services.bob.uuid.uuid4", return_value=fixed_uuid):
                key = bob.put_file(local_file)

        expected = f"eg-dump/frames/tiktok/{fixed_uuid}.png"
        self.assertEqual(key, expected)
        self.mock_api.batch_bucket_files.assert_called_once_with(
            bucket_id="org/test-bucket",
            add=[(local_file, expected)],
            token="hf_test_token",
        )

    def test_put_file_url_returns_full_key(self) -> None:
        fixed_uuid = uuid.UUID("33333333-4444-5555-6666-777777777777")
        bob = BlockObject(dir="eg-dump/media/x")

        mock_resp = MagicMock()
        mock_resp.__enter__.return_value = mock_resp
        mock_resp.__exit__.return_value = False
        mock_resp.headers = {"Content-Type": "image/jpeg"}
        mock_resp.iter_content.return_value = [b"jpeg-data"]

        with patch("services.bob.requests.get", return_value=mock_resp), patch(
            "services.bob.uuid.uuid4", return_value=fixed_uuid
        ):
            key = bob.put_file("https://cdn.example/download")

        expected = f"eg-dump/media/x/{fixed_uuid}.jpg"
        self.assertEqual(key, expected)
        _, kwargs = self.mock_api.batch_bucket_files.call_args
        self.assertEqual(kwargs["add"][0][1], expected)

    def test_get_uses_full_key_directly_ignoring_dir(self) -> None:
        bob = BlockObject(dir="eg-dump/other")

        url = bob.get("eg-dump/thumbnails/instagram/1111.jpg")
        self.assertEqual(
            url,
            "https://huggingface.co/buckets/org/test-bucket/resolve/eg-dump/thumbnails/instagram/1111.jpg?download=true",
        )

        url_leading_slash = bob.get("/eg-dump/html/instagram:tags/file name.txt")
        self.assertEqual(
            url_leading_slash,
            "https://huggingface.co/buckets/org/test-bucket/resolve/eg-dump/html/instagram%3Atags/file%20name.txt?download=true",
        )

        for bad_key in ("", "   ", "/", " / "):
            with self.assertRaises(ValueError):
                bob.get(bad_key)

    def test_delete_uses_full_key_directly_ignoring_dir(self) -> None:
        bob = BlockObject(dir="eg-dump/other")

        self.assertTrue(bob.delete("eg-dump/thumbnails/instagram/1111.jpg"))
        self.mock_api.batch_bucket_files.assert_called_once_with(
            bucket_id="org/test-bucket",
            delete=["eg-dump/thumbnails/instagram/1111.jpg"],
            token="hf_test_token",
        )

        self.assertFalse(bob.delete(""))
        self.assertFalse(bob.delete(" / "))

        self.mock_api.batch_bucket_files.side_effect = BucketNotFoundError(
            "missing", response=MagicMock()
        )
        self.assertFalse(bob.delete("eg-dump/thumbnails/instagram/missing.jpg"))


if __name__ == "__main__":
    unittest.main()
