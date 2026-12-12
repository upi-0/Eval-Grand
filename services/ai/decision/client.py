from __future__ import annotations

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

    def evaluate(
        self,
        state: Any,
        questions: Mapping[str, Question | dict[str, Any]],
        assets: Optional[Mapping[str, ImageAsset | dict[str, Any]]] = None,
    ) -> DecisionResponse:
        if not self.config.api_key:
            raise DecisionAPIError(
                "Missing Decision Model API key. Set AI_DECISION_API_KEY.",
                transient=False,
            )

        serialized_questions = {
            key: (q.to_dict() if hasattr(q, "to_dict") else dict(q))
            for key, q in questions.items()
        }

        payload: dict[str, Any] = {
            "model": self.config.model,
            "state": state,
            "questions": serialized_questions,
        }

        headers = {
            "Authorization": f"Bearer {self.config.api_key}",
            "Content-Type": "application/json",
        }

        if assets:
            payload["assets"] = {
                key: (a.to_dict() if hasattr(a, "to_dict") else dict(a))
                for key, a in assets.items()
            }
            headers["TypeSafe-Danger-Zone-Images"] = "true"

        endpoint = self._resolve_endpoint()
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

            return DecisionResponse.from_dict(body)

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
