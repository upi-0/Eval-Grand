from __future__ import annotations

import re
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

ConfidenceLevel = Literal["low", "medium", "high"]
RegencyType = Literal["KOTA", "KABUPATEN"]

IncidentCategory = Literal[
    "Bencana Alam",
    "Tanah Longsor",
    "Banjir",
    "Kerusakan Infrastruktur",
    "Kecelakaan",
    "Kriminalitas",
    "Sosial",
    "Lingkungan",
    "Lainnya",
]


class PostCommentPayload(BaseModel):
    post_id: Optional[str] = None  # Crawler
    text: Optional[str] = None  # Crawler
    author: Optional[str] = None  # Crawler
    author_id: Optional[str] = None  # Crawler
    timestamp: Optional[str] = None  # Crawler
    like_count: Optional[int] = None  # Crawler


class PostFramePayload(BaseModel):
    frame_bob: Optional[str] = None  # Crawler
    context: Optional[str] = None  # Crawler (OCR text)


class PostDataPayload(BaseModel):
    thumbnail_frames: Optional[list[PostFramePayload]] = None  # Crawler
    comments: Optional[list[PostCommentPayload]] = None  # Crawler
    uploader: Optional[str] = None  # Crawler
    uploader_id: Optional[str] = None  # Crawler
    channel: Optional[str] = None  # Crawler
    media_type: Optional[str] = None  # Crawler
    like_count: Optional[int] = None  # Crawler
    comment_count: Optional[int] = None  # Crawler
    title: Optional[str] = None  # Crawler
    duration: Optional[float] = None  # Crawler


class PostPayload(BaseModel):
    """Pydantic representation of `services.crawler.output.PostInformation`."""

    model_config = ConfigDict(extra="allow")

    source: Optional[str] = None  # Crawler
    url: Optional[str] = None  # Crawler
    taken_at: Optional[str] = None  # Crawler
    caption: Optional[str] = None  # Crawler
    thumbnail_bob: Optional[str] = None  # Crawler / 2A BlockObject key
    data: Optional[PostDataPayload] = None  # Crawler (1B fulfill)
    metadata: Optional[dict[str, Any]] = None  # Crawler
    followed_tags: Optional[list[str]] = None  # Crawler
    looked_up: bool = False  # Crawler (1B fulfill)
    validations: Optional[dict[str, Any]] = None  # Pipeline (carried 2A/2B validations)

    def to_crawler_dict(self) -> dict[str, Any]:
        return self.model_dump()


class FirstValidateScores(BaseModel):
    thumbnail_matches_caption: Optional[float] = None  # Decision
    thumbnail_actionable: Optional[float] = None  # Decision
    caption_actionable: Optional[float] = None  # Decision
    caption_has_context_and_location: Optional[float] = None  # Decision
    complaint_category: Optional[str] = None  # Decision
    complaint_category_confidence: Optional[float] = None  # Decision
    complaint_category_probabilities: dict[str, float] = Field(default_factory=dict)  # Decision


class FirstValidationSummary(BaseModel):
    """Compact 2A validation summary carried in `validations.first`."""

    matched: bool  # Gate (derived from Decision)
    reason: str  # Gate (derived from Decision)
    evaluated_caption: bool  # Metadata (2A runner)
    evaluated_thumbnail: bool  # Metadata (2A runner)
    scores: FirstValidateScores = Field(default_factory=FirstValidateScores)  # Decision


class FirstValidateResult(BaseModel):
    post_url: str  # Metadata (post URL)
    source: str  # Metadata (crawler source)
    matched: bool  # Gate (derived from Decision)
    reason: str  # Gate (derived from Decision)
    evaluated_caption: bool  # Metadata (2A runner)
    evaluated_thumbnail: bool  # Metadata (2A runner)
    thumbnail_bob: Optional[str] = None  # Metadata (BlockObject key)
    scores: FirstValidateScores = Field(default_factory=FirstValidateScores)  # Decision
    raw_answers: dict[str, Any] = Field(default_factory=dict)  # Decision (raw API response)


_KOTA_PREFIX_RE = re.compile(r"^(?:kota\s+administrasi|kota)\s+", re.IGNORECASE)
_KABUPATEN_PREFIX_RE = re.compile(
    r"^(?:kabupaten\s+administrasi|kabupaten|kab\.?)\s+", re.IGNORECASE
)


class LocationInfo(BaseModel):
    """Verified Indonesian location hierarchy extracted by OSINT Harness."""

    model_config = ConfigDict(extra="forbid")

    provinsi: str = ""  # Harness (verified provinsi without prefix, or "")
    regency: str = ""  # Harness (verified Kabupaten/Kota bare name without prefix, or "")
    type: Optional[RegencyType] = None  # Harness (KOTA | KABUPATEN, or None when unconfirmed)
    kecamatan: str = ""  # Harness (verified kecamatan without prefix, or "")
    jalan: str = ""  # Harness (verified road name/corridor, or "")

    @model_validator(mode="before")
    @classmethod
    def _normalize_regency_and_type(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data

        out = dict(data)
        raw_regency = out.get("regency")
        raw_type = out.get("type")

        inferred_type: Optional[str] = None
        if isinstance(raw_regency, str):
            cleaned = raw_regency.strip()
            if _KOTA_PREFIX_RE.match(cleaned):
                inferred_type = "KOTA"
                cleaned = _KOTA_PREFIX_RE.sub("", cleaned).strip()
            elif _KABUPATEN_PREFIX_RE.match(cleaned):
                inferred_type = "KABUPATEN"
                cleaned = _KABUPATEN_PREFIX_RE.sub("", cleaned).strip()
            out["regency"] = cleaned

        if isinstance(raw_type, str):
            upper_type = raw_type.strip().upper()
            if not upper_type:
                out["type"] = inferred_type
            elif upper_type in {"KOTA", "KABUPATEN"}:
                out["type"] = upper_type
            elif upper_type in {"KAB", "KAB."}:
                out["type"] = "KABUPATEN"
            else:
                out["type"] = raw_type.strip()
        elif raw_type is None and inferred_type is not None:
            out["type"] = inferred_type

        if not (out.get("regency") or "").strip():
            out["regency"] = ""
            if out.get("type") in {None, "", "KOTA", "KABUPATEN"}:
                out["type"] = None

        return out


class AuthorityInfo(BaseModel):
    """Responsible authority and its verified public response (if any)."""

    model_config = ConfigDict(extra="forbid")

    name: str  # Harness (Name of authority)
    score: ConfidenceLevel  # Harness (Importance for taking responsibility: low | medium | high)
    confidence: ConfidenceLevel  # Harness (LLM confidence in writing this field: low | medium | high)
    response: Optional[str] = None  # Harness (Response from the authority, if they have responded)
    source: list[str] = Field(default_factory=list)  # Harness (Source URLs/domains of authority response)


class OsintExtractionResult(BaseModel):
    """Structured 2B OSINT extraction output produced directly by `agy -p --agent osint-extractor`."""

    model_config = ConfigDict(extra="forbid")

    date: str  # Harness (Event or post date in YYYY-MM-DD format)
    location: LocationInfo  # Harness (Verified location hierarchy)
    authorities: list[AuthorityInfo] = Field(default_factory=list)  # Harness (Responsible authorities & responses)
    context: str  # Harness (PII-redacted concise factual Indonesian summary)
    category: list[IncidentCategory] = Field(min_length=1)  # Harness (Controlled Indonesian categories)
    confidence: ConfidenceLevel  # Harness (Overall verification confidence: low | medium | high)
    sources: list[str] = Field(default_factory=list)  # Harness (Corroborating web search URLs/domains)
    is_recent_incident: bool  # Harness (True if recent incident, False if old repost)
    is_genuine_complaint: bool  # Harness (True if real complaint, False if sarcasm/spam/opini)
    sensitivity_tier: Literal["public_service", "sensitive_legal", "needs_evidence"]  # Harness (Sensitivity tier)


class SecondValidatePriorityScores(BaseModel):
    """Calibrated 2B priority sub-scores computed by Decision (Jev 1.14) from Harness output."""

    urgency_impact: Optional[float] = None  # Decision (Public safety risk & impact severity)
    evidence_completeness: Optional[float] = None  # Decision (Location/source/frame/OCR completeness)
    priority_score: float  # Decision (Weighted composite 0.0-1.0, decoupled from virality)


class SecondValidateResult(OsintExtractionResult):
    """Full Pilar 2B validation result stored in `validations.second`."""

    post_url: str  # Metadata (Post URL)
    source: str  # Metadata (Crawler source)
    priority_score: float  # Decision (Calibrated 0.0-1.0 priority score from Jev 1.14)
    priority_breakdown: SecondValidatePriorityScores = Field(
        default_factory=lambda: SecondValidatePriorityScores(priority_score=0.0)
    )  # Decision (Sub-score breakdown)
    publishing_decision: Literal[
        "auto_publish", "human_verifier", "needs_more_evidence", "reject"
    ]  # Gate (Deterministic Tiered Confidence Gate derived from Harness + Decision)
    decision_reason: str = ""  # Gate (Human-readable gate explanation)


class OsintMetadata(BaseModel):
    """Execution metadata for the 2B OSINT Harness + Decision run stored in top-level `osint`."""

    model: Optional[str] = None  # Metadata (Harness model ID used by agy)
    agent: Optional[str] = None  # Metadata (Harness agent name, e.g. osint-extractor)
    decision_model: Optional[str] = None  # Metadata (Decision model ID, e.g. jev-1.14)
    executed_at: str  # Metadata (ISO-8601 UTC timestamp of when OSINT ran)
    duration_seconds: float  # Metadata (Total 2B execution time in seconds)
    images_inspected: int = 0  # Metadata (Number of local images passed to Harness)
    comments_inspected: int = 0  # Metadata (Number of pruned comments passed to Harness)


class ValidationsEnvelope(BaseModel):
    """Merged 2A + 2B validation results carried in top-level `validations`."""

    first: Optional[FirstValidationSummary] = None  # Decision + Gate (Pilar 2A)
    second: SecondValidateResult  # Harness + Decision + Gate (Pilar 2B)


class CoreReportPayload(BaseModel):
    """Final JSON payload forwarded from `second_validate` to `services/core`."""

    post: dict[str, Any]  # Crawler (PostInformation dict without duplicate validations)
    validations: ValidationsEnvelope  # Merged 2A + 2B validations
    osint: OsintMetadata  # Metadata (Model used, OSINT execution date, duration, counts)


class AuditAuthorityMessageRequest(BaseModel):
    """Async OPD response audit job published by `services/core` to `ai.audit_authority_message`."""

    response_id: str
    report_id: str
    public_id: str
    authority_id: str
    authority_name: str
    sensitivity_tier: Literal["public_service", "sensitive_legal", "needs_evidence"] = "public_service"
    report_context: str = ""
    message: str
    proof_of_action_note: Optional[str] = None
    proof_of_action_media_bob: Optional[str] = None
    procedural_status: Optional[str] = None
    registration_number: Optional[str] = None
    requested_resolution: bool = False


class AuditAuthorityMessageResult(BaseModel):
    """Async OPD response audit result published by `services/ai` to `core.audit_authority_message`."""

    response_id: str
    report_id: str
    authority_id: str
    requested_resolution: bool = False
    audit_status: Literal["completed", "failed"]
    audit_is_substantive: Optional[bool] = None
    audit_label: Optional[str] = None
    audit_missing_elements: list[str] = Field(default_factory=list)
    audit_explanation: Optional[str] = None
    audit_model: Optional[str] = None
    scores: dict[str, Any] = Field(default_factory=dict)
