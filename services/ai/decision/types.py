from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, Optional, Union


@dataclass(frozen=True)
class Noul:
    instructions: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": "noul",
            "instructions": self.instructions,
        }

    def to_openai_dict(self, name: str) -> dict[str, Any]:
        return {
            "name": name,
            "type": "predicate",
            "instructions": self.instructions,
        }


@dataclass(frozen=True)
class Choice:
    instructions: str
    criteria: dict[str, str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": "choice",
            "instructions": self.instructions,
            "criteria": dict(self.criteria),
        }

    def to_openai_dict(self, name: str) -> dict[str, Any]:
        return {
            "name": name,
            "type": "choice",
            "instructions": self.instructions,
            "choices": [
                {"value": str(k), "description": str(v)}
                for k, v in self.criteria.items()
            ],
        }


@dataclass(frozen=True)
class Score:
    instructions: str
    criteria: Optional[list[str]] = None
    min_value: Optional[float] = None
    max_value: Optional[float] = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "type": "score",
            "instructions": self.instructions,
        }
        if self.criteria is not None:
            payload["criteria"] = list(self.criteria)
        if self.min_value is not None:
            payload["min_value"] = self.min_value
        if self.max_value is not None:
            payload["max_value"] = self.max_value
        return payload

    def to_openai_dict(self, name: str) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "name": name,
            "type": "score",
            "instructions": self.instructions,
        }
        if self.criteria is not None:
            payload["levels"] = [
                {"label": str(item), "description": str(item)}
                for item in self.criteria
            ]
        return payload


@dataclass(frozen=True)
class Box:
    instructions: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": "box",
            "instructions": self.instructions,
        }


Question = Union[Noul, Choice, Score, Box]


@dataclass(frozen=True)
class ImageAsset:
    format: Literal["png", "jpg", "jpeg"]
    data_base64: str

    @property
    def mime_type(self) -> str:
        return "image/png" if self.format == "png" else "image/jpeg"

    def to_data_uri(self) -> str:
        if self.data_base64.startswith("data:"):
            return self.data_base64
        return f"data:{self.mime_type};base64,{self.data_base64}"

    def to_input_image_dict(self) -> dict[str, Any]:
        return {
            "type": "input_image",
            "image_url": self.to_data_uri(),
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": "image",
            "format": self.format,
            "data_base64": self.data_base64,
        }


@dataclass(frozen=True)
class NoulAnswer:
    noul: float
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ChoiceAnswer:
    choice: str
    probabilities: dict[str, float] = field(default_factory=dict)
    confidence: Optional[float] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ScoreAnswer:
    score: float
    probabilities: Any = None
    confidence: Optional[float] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class BoxAnswer:
    boxes: list[dict[str, Any]] = field(default_factory=list)
    confidence: Optional[float] = None
    raw: dict[str, Any] = field(default_factory=dict)


Answer = Union[NoulAnswer, ChoiceAnswer, ScoreAnswer, BoxAnswer, dict[str, Any]]


@dataclass(frozen=True)
class DecisionUsage:
    input_tokens: int = 0
    output_tokens: int = 0


def _parse_answer(raw_answer: Any) -> Answer:
    if not isinstance(raw_answer, dict):
        return {"value": raw_answer}

    ans_type = (raw_answer.get("type") or "").strip().lower()

    if ans_type in ("noul", "yes_no") or (not ans_type and "noul" in raw_answer):
        val = raw_answer.get("noul")
        if val is None:
            val = raw_answer.get("probability")
        if val is not None:
            return NoulAnswer(
                noul=float(val),
                raw=raw_answer,
            )

    if ans_type == "predicate" or (not ans_type and "probability" in raw_answer):
        return NoulAnswer(
            noul=float(raw_answer["probability"]),
            raw=raw_answer,
        )

    if ans_type == "choice" or (not ans_type and "choice" in raw_answer):
        raw_probs = raw_answer.get("probabilities") or raw_answer.get("scores") or {}
        if isinstance(raw_probs, list):
            probs = {
                str(item["value"]): float(item["probability"])
                for item in raw_probs
                if isinstance(item, dict) and "value" in item and "probability" in item
            }
        elif isinstance(raw_probs, dict):
            probs = {str(k): float(v) for k, v in raw_probs.items()}
        else:
            probs = {}
        conf = raw_answer.get("confidence")
        return ChoiceAnswer(
            choice=str(raw_answer["choice"]),
            probabilities=probs,
            confidence=float(conf) if conf is not None else None,
            raw=raw_answer,
        )

    if ans_type == "score" or (not ans_type and "score" in raw_answer):
        conf = raw_answer.get("confidence")
        return ScoreAnswer(
            score=float(raw_answer["score"]),
            probabilities=raw_answer.get("probabilities"),
            confidence=float(conf) if conf is not None else None,
            raw=raw_answer,
        )

    if ans_type == "box" or (not ans_type and ("boxes" in raw_answer or "box" in raw_answer)):
        raw_boxes = raw_answer.get("boxes")
        if raw_boxes is None:
            single = raw_answer.get("box")
            raw_boxes = [single] if isinstance(single, dict) else (single or [])
        conf = raw_answer.get("confidence")
        return BoxAnswer(
            boxes=list(raw_boxes),
            confidence=float(conf) if conf is not None else None,
            raw=raw_answer,
        )

    return raw_answer


@dataclass(frozen=True)
class DecisionResponse:
    id: Optional[str]
    model: Optional[str]
    answers: dict[str, Answer]
    usage: DecisionUsage
    raw: dict[str, Any] = field(default_factory=dict)

    def get_noul(self, key: str) -> Optional[float]:
        ans = self.answers.get(key)
        if isinstance(ans, NoulAnswer):
            return ans.noul
        return None

    def get_choice(self, key: str) -> Optional[ChoiceAnswer]:
        ans = self.answers.get(key)
        if isinstance(ans, ChoiceAnswer):
            return ans
        return None

    def get_score(self, key: str) -> Optional[ScoreAnswer]:
        ans = self.answers.get(key)
        if isinstance(ans, ScoreAnswer):
            return ans
        return None

    def get_box(self, key: str) -> Optional[BoxAnswer]:
        ans = self.answers.get(key)
        if isinstance(ans, BoxAnswer):
            return ans
        return None

    def raw_answers_dict(self) -> dict[str, Any]:
        raw_answers = self.raw.get("answers")
        if isinstance(raw_answers, dict):
            return dict(raw_answers)
        if isinstance(raw_answers, list):
            result: dict[str, Any] = {}
            for idx, item in enumerate(raw_answers):
                if isinstance(item, dict):
                    key = str(item.get("name") or idx)
                    result[key] = item
                else:
                    result[str(idx)] = item
            return result
        return {}

    @classmethod
    def from_dict(
        cls,
        payload: dict[str, Any],
        *,
        question_keys: Optional[list[str]] = None,
    ) -> "DecisionResponse":
        raw_answers = payload.get("answers")
        parsed_answers: dict[str, Answer] = {}
        if isinstance(raw_answers, dict):
            parsed_answers = {
                key: _parse_answer(val) for key, val in raw_answers.items()
            }
        elif isinstance(raw_answers, list):
            for idx, item in enumerate(raw_answers):
                key: Optional[str] = None
                if isinstance(item, dict) and item.get("name"):
                    key = str(item["name"])
                elif question_keys and idx < len(question_keys):
                    key = question_keys[idx]
                else:
                    key = str(idx)
                parsed_answers[key] = _parse_answer(item)
        raw_usage = payload.get("usage") or {}
        usage = DecisionUsage(
            input_tokens=int(
                raw_usage.get("input_tokens")
                or raw_usage.get("prompt_tokens")
                or 0
            ),
            output_tokens=int(
                raw_usage.get("output_tokens")
                or raw_usage.get("completion_tokens")
                or 0
            ),
        )
        return cls(
            id=payload.get("id") or payload.get("request_id"),
            model=payload.get("model"),
            answers=parsed_answers,
            usage=usage,
            raw=payload,
        )
