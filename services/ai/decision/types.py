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

    if ans_type == "noul" or (not ans_type and "noul" in raw_answer):
        return NoulAnswer(
            noul=float(raw_answer["noul"]),
            raw=raw_answer,
        )

    if ans_type == "choice" or (not ans_type and "choice" in raw_answer):
        probs = {
            str(k): float(v)
            for k, v in (raw_answer.get("probabilities") or {}).items()
        }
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

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "DecisionResponse":
        raw_answers = payload.get("answers") or {}
        parsed_answers: dict[str, Answer] = {
            key: _parse_answer(val) for key, val in raw_answers.items()
        }
        raw_usage = payload.get("usage") or {}
        usage = DecisionUsage(
            input_tokens=int(raw_usage.get("input_tokens") or 0),
            output_tokens=int(raw_usage.get("output_tokens") or 0),
        )
        return cls(
            id=payload.get("id") or payload.get("request_id"),
            model=payload.get("model"),
            answers=parsed_answers,
            usage=usage,
            raw=payload,
        )
