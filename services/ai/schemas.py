from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class PostCommentPayload(BaseModel):
    post_id: Optional[str] = None
    text: Optional[str] = None
    author: Optional[str] = None
    author_id: Optional[str] = None
    timestamp: Optional[str] = None
    like_count: Optional[int] = None


class PostFramePayload(BaseModel):
    frame_bob: Optional[str] = None
    context: Optional[str] = None


class PostDataPayload(BaseModel):
    thumbnail_frames: Optional[list[PostFramePayload]] = None
    comments: Optional[list[PostCommentPayload]] = None
    uploader: Optional[str] = None
    uploader_id: Optional[str] = None
    channel: Optional[str] = None
    media_type: Optional[str] = None
    like_count: Optional[int] = None
    comment_count: Optional[int] = None
    title: Optional[str] = None
    duration: Optional[float] = None


class PostPayload(BaseModel):
    """Pydantic representation of `services.crawler.output.PostInformation`."""

    model_config = ConfigDict(extra="allow")

    source: Optional[str] = None
    url: Optional[str] = None
    taken_at: Optional[str] = None
    caption: Optional[str] = None
    thumbnail_bob: Optional[str] = None
    data: Optional[PostDataPayload] = None
    metadata: Optional[dict[str, Any]] = None
    followed_tags: Optional[list[str]] = None
    looked_up: bool = False

    def to_crawler_dict(self) -> dict[str, Any]:
        return self.model_dump()


class FirstValidateScores(BaseModel):
    thumbnail_matches_caption: Optional[float] = None
    thumbnail_actionable: Optional[float] = None
    caption_actionable: Optional[float] = None
    caption_has_context_and_location: Optional[float] = None
    complaint_category: Optional[str] = None
    complaint_category_confidence: Optional[float] = None
    complaint_category_probabilities: dict[str, float] = Field(default_factory=dict)


class FirstValidateResult(BaseModel):
    post_url: str
    source: str
    matched: bool
    reason: str
    evaluated_caption: bool
    evaluated_thumbnail: bool
    thumbnail_bob: Optional[str] = None
    scores: FirstValidateScores = Field(default_factory=FirstValidateScores)
    raw_answers: dict[str, Any] = Field(default_factory=dict)


class SecondValidateResult(BaseModel):
    """Reusable 2B output schema designed for `agy -p --json-schema`."""

    post_url: str
    valid_location: bool
    matched_region_entity: Optional[str] = None
    target_agency: Optional[str] = None
    is_recent_incident: bool
    is_genuine_complaint: bool
    sensitivity_tier: Literal["public_service", "sensitive_legal", "needs_evidence"]
    priority_score: float
    redacted_summary: str
    publishing_decision: Literal[
        "auto_publish", "human_verifier", "needs_more_evidence", "reject"
    ]
