from __future__ import annotations

import io
import threading
from collections.abc import Callable
from typing import Any, Optional

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError


class OCRError(Exception):
    """Raised when OCR initialization, image decoding, or inference fails."""


def _default_rapidocr_factory() -> Any:
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError as exc:
        raise OCRError(
            "rapidocr-onnxruntime is not installed; install it to enable OCR"
        ) from exc
    return RapidOCR()


class OCREngine:
    """Thread-safe lazy wrapper around RapidOCR for extracting text from image bytes."""

    def __init__(self, backend_factory: Optional[Callable[[], Any]] = None) -> None:
        self._backend_factory = backend_factory or _default_rapidocr_factory
        self._backend: Any = None
        self._lock = threading.Lock()

    def _get_backend(self) -> Any:
        if self._backend is None:
            with self._lock:
                if self._backend is None:
                    try:
                        self._backend = self._backend_factory()
                    except OCRError:
                        raise
                    except Exception as exc:
                        raise OCRError(f"Failed to initialize OCR backend: {exc}") from exc
        return self._backend

    def extract_text(self, image_bytes: bytes) -> Optional[str]:
        if not image_bytes:
            return None

        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                upright = ImageOps.exif_transpose(img)
                rgb = upright.convert("RGB")
                img_array = np.asarray(rgb)
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise OCRError(f"Invalid image bytes for OCR: {exc}") from exc

        backend = self._get_backend()
        try:
            raw_output = backend(img_array)
        except Exception as exc:
            raise OCRError(f"OCR inference failed: {exc}") from exc

        result = raw_output[0] if isinstance(raw_output, tuple) else raw_output
        if not result:
            return None

        lines: list[str] = []
        for item in result:
            if isinstance(item, (list, tuple)) and len(item) >= 2 and item[1] is not None:
                text = str(item[1]).strip()
                if text:
                    lines.append(text)

        return "\n".join(lines) if lines else None


_default_engine: Optional[OCREngine] = None
_default_engine_lock = threading.Lock()


def get_default_engine() -> OCREngine:
    global _default_engine
    if _default_engine is None:
        with _default_engine_lock:
            if _default_engine is None:
                _default_engine = OCREngine()
    return _default_engine


def extract_text(image_bytes: bytes) -> Optional[str]:
    """Convenience function using the module-level lazy OCREngine singleton."""
    return get_default_engine().extract_text(image_bytes)
