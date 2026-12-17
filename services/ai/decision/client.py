from __future__ import annotations

import json
import time
from collections.abc import Callable, Mapping
from typing import Any, Optional

import requests

from ..config import DecisionConfig
from .types import (
    Box,
    BoxAnswer,
    Choice,
    ChoiceAnswer,
    DecisionResponse,
    ImageAsset,
    Noul,
    Question,
    Score,
    ScoreAnswer,
)

_TRANSIENT_HTTP_CODES = frozenset({408, 429, 500, 502, 503, 504})


class DecisionAPIError(Exception):
    """Raised when the Jev 1.14 Decision Model HTTP API fails."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        response_body: Optional[str] = None,
        transient: bool = False,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.response_body = response_body
        self.transient = transient


class DecisionClient:
    """Custom `requests`-based client for TypeSafe AI Jev 1.14 Decision Models."""

    def __init__(
        self,
        config: Optional[DecisionConfig] = None,
        session: Optional[requests.Session] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.config = config or DecisionConfig.from_env()
        self.session = session or requests.Session()
        self._sleep = sleep_fn

    def _resolve_endpoint(self) -> str:
        base = self.config.base_url.rstrip("/")
        endpoint = (self.config.endpoint or "systemone").strip()
        endpoint_lower = endpoint.lower()

        if endpoint_lower == "decisions":
            if base.endswith("/api/alpha/decisions"):
                return base
            if base.endswith("/api"):
                return f"{base}/alpha/decisions"
            return f"{base}/api/alpha/decisions"

        if endpoint_lower == "systemone":
            if base.endswith("/v1/systemone"):
                return base
            if base.endswith("/v1"):
                return f"{base}/systemone"
            return f"{base}/v1/systemone"

        rel = endpoint.lstrip("/")
        if not rel:
            return base
        return f"{base}/{rel}"

    def _uses_openai_decisions_format(self, endpoint: str) -> bool:
        endpoint_lower = endpoint.rstrip("/").lower()
        if endpoint_lower.endswith("/v1/systemone") or endpoint_lower.endswith("/api/alpha/decisions"):
            return False
        model_lower = (self.config.model or "").strip().lower()
        return endpoint_lower.endswith("/decisions") and "jev" not in model_lower

    @staticmethod
    def _serialize_input_image(asset: ImageAsset | dict[str, Any]) -> dict[str, Any]:
        if isinstance(asset, ImageAsset):
            return asset.to_input_image_dict()
        raw = dict(asset)
        if "image_url" in raw:
            return {
                "type": raw.get("type") or "input_image",
                "image_url": raw["image_url"],
            }
        fmt = str(raw.get("format") or "jpg").lower()
        if fmt not in ("png", "jpg", "jpeg"):
            fmt = "jpg"
        return ImageAsset(
            format=fmt,  # type: ignore[arg-type]
            data_base64=str(raw.get("data_base64") or ""),
        ).to_input_image_dict()

    @staticmethod
    def _serialize_openai_question(
        key: str,
        question: Question | dict[str, Any],
    ) -> dict[str, Any]:
        if hasattr(question, "to_openai_dict"):
            return question.to_openai_dict(key)  # type: ignore[union-attr]
        raw = dict(question)
        q_type = str(raw.get("type") or "").strip().lower()
        if q_type == "noul":
            return {
                "name": key,
                "type": "predicate",
                "instructions": raw.get("instructions", ""),
            }
        if q_type == "choice" and "choices" not in raw and isinstance(raw.get("criteria"), dict):
            return {
                "name": key,
                "type": "choice",
                "instructions": raw.get("instructions", ""),
                "choices": [
                    {"value": str(k), "description": str(v)}
                    for k, v in raw["criteria"].items()
                ],
            }
        if q_type == "score" and "levels" not in raw and isinstance(raw.get("criteria"), list):
            return {
                "name": key,
                "type": "score",
                "instructions": raw.get("instructions", ""),
                "levels": [
                    {"label": str(item), "description": str(item)}
                    for item in raw["criteria"]
                ],
            }
        raw.setdefault("name", key)
        return raw

    def evaluate(
        self,
        state: Any,
        questions: Mapping[str, Question | dict[str, Any]],
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
        *,
        use_openai_format: Optional[bool] = None,
    ) -> DecisionResponse:
        if not self.config.api_key:
            raise DecisionAPIError(
                "Missing Decision Model API key. Set AI_DECISION_API_KEY.",
                transient=False,
            )

        endpoint = self._resolve_endpoint()
        openai_mode = (
            self._uses_openai_decisions_format(endpoint)
            if use_openai_format is None
            else use_openai_format
        )

        headers = {
            "Authorization": f"Bearer {self.config.api_key}",
            "Content-Type": "application/json",
        }

        if openai_mode:
            state_text = (
                state
                if isinstance(state, str)
                else json.dumps(state, ensure_ascii=False)
            )
            content: list[dict[str, Any]] = [
                {"type": "input_text", "text": state_text}
            ]
            if assets:
                for asset in assets.values():
                    content.append(self._serialize_input_image(asset))

            payload: dict[str, Any] = {
                "model": self.config.model,
                "input": [{"role": "user", "content": content}],
                "questions": [
                    self._serialize_openai_question(key, q)
                    for key, q in questions.items()
                ],
            }
        else:
            serialized_questions = {
                key: (q.to_dict() if hasattr(q, "to_dict") else dict(q))
                for key, q in questions.items()
            }

            payload = {
                "model": self.config.model,
                "state": state,
                "questions": serialized_questions,
            }

            if assets:
                payload["assets"] = {
                    key: (a.to_dict() if hasattr(a, "to_dict") else dict(a))
                    for key, a in assets.items()
                }
                headers["TypeSafe-Danger-Zone-Images"] = "true"

        question_keys = list(questions.keys())
        max_attempts = max(1, self.config.max_retries + 1)

        for attempt in range(max_attempts):
            try:
                resp = self.session.post(
                    endpoint,
                    headers=headers,
                    json=payload,
                    timeout=self.config.timeout,
                )
            except (requests.Timeout, requests.ConnectionError) as exc:
                if attempt < max_attempts - 1:
                    self._sleep(self.config.retry_backoff * (2**attempt))
                    continue
                raise DecisionAPIError(
                    f"Decision API request failed after {max_attempts} attempts: {exc}",
                    transient=True,
                ) from exc
            except requests.RequestException as exc:
                raise DecisionAPIError(
                    f"Decision API request error: {exc}",
                    transient=False,
                ) from exc

            if resp.status_code in _TRANSIENT_HTTP_CODES:
                if attempt < max_attempts - 1:
                    self._sleep(self.config.retry_backoff * (2**attempt))
                    continue
                raise DecisionAPIError(
                    f"Decision API transient HTTP {resp.status_code}",
                    status_code=resp.status_code,
                    response_body=resp.text,
                    transient=True,
                )

            if resp.status_code >= 400:
                raise DecisionAPIError(
                    f"Decision API HTTP {resp.status_code}: {resp.text[:300]}",
                    status_code=resp.status_code,
                    response_body=resp.text,
                    transient=False,
                )

            try:
                body = resp.json()
            except ValueError as exc:
                raise DecisionAPIError(
                    f"Decision API returned invalid JSON: {exc}",
                    status_code=resp.status_code,
                    response_body=resp.text,
                    transient=False,
                ) from exc

            return DecisionResponse.from_dict(body, question_keys=question_keys)

        raise DecisionAPIError("Decision API failed unexpectedly", transient=True)

    def noul(
        self,
        state: Any,
        instructions: str,
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
    ) -> float:
        resp = self.evaluate(
            state=state,
            questions={"result": Noul(instructions=instructions)},
            assets=assets,
        )
        value = resp.get_noul("result")
        if value is None:
            raise DecisionAPIError("Missing 'result' noul answer in Decision API response")
        return value

    def choice(
        self,
        state: Any,
        instructions: str,
        criteria: dict[str, str],
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
    ) -> ChoiceAnswer:
        resp = self.evaluate(
            state=state,
            questions={"result": Choice(instructions=instructions, criteria=criteria)},
            assets=assets,
        )
        ans = resp.get_choice("result")
        if ans is None:
            raise DecisionAPIError("Missing 'result' choice answer in Decision API response")
        return ans

    def score(
        self,
        state: Any,
        instructions: str,
        criteria: Optional[list[str]] = None,
        min_value: Optional[float] = None,
        max_value: Optional[float] = None,
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
    ) -> ScoreAnswer:
        resp = self.evaluate(
            state=state,
            questions={
                "result": Score(
                    instructions=instructions,
                    criteria=criteria,
                    min_value=min_value,
                    max_value=max_value,
                )
            },
            assets=assets,
        )
        ans = resp.get_score("result")
        if ans is None:
            raise DecisionAPIError("Missing 'result' score answer in Decision API response")
        return ans

    def box(
        self,
        state: Any,
        instructions: str,
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
    ) -> BoxAnswer:
        resp = self.evaluate(
            state=state,
            questions={"result": Box(instructions=instructions)},
            assets=assets,
        )
        ans = resp.get_box("result")
        if ans is None:
            raise DecisionAPIError("Missing 'result' box answer in Decision API response")
        return ans
