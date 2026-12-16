from __future__ import annotations

from typing import Any, Literal, Optional

from .config import FirstValidateCriteriaConfig
from .decision.types import Choice, DecisionResponse, Noul, Question
from .schemas import (
    FirstValidateScores,
    OsintExtractionResult,
    PostPayload,
    SecondValidatePriorityScores,
)

COMPLAINT_CATEGORY_CRITERIA: dict[str, str] = {
    "public_infrastructure": (
        "Damaged roads, bridges, potholes, streetlights, drainage, floods, uncollected "
        "garbage, or physical public facility hazards requiring Pemda/OPD follow-up."
    ),
    "public_service": (
        "Administrative, healthcare, education, licensing, utility, or local government "
        "public service delivery failures."
    ),
    "legal_apparatus": (
        "Alleged law violations, extortion (pungli), abuse of authority, public safety "
        "threats, or misconduct involving government officials or law enforcement (APH)."
    ),
    "not_actionable": (
        "Promotions, ads, memes, entertainment, personal selfies, giveaways, generic "
        "political commentary without a concrete local incident, or spam."
    ),
}


def build_first_validate_state(
    post: PostPayload,
    *,
    pilot_region: str,
    asset_key: Optional[str] = None,
) -> dict[str, Any]:
    state: dict[str, Any] = {
        "pilot_region": pilot_region,
        "source": (post.source or "unknown").strip() or "unknown",
        "url": post.url or "",
    }
    if post.taken_at:
        state["taken_at"] = post.taken_at
    if post.followed_tags:
        state["followed_tags"] = post.followed_tags

    caption = (post.caption or "").strip()
    if caption:
        state["caption"] = caption
    if asset_key:
        state["thumbnail"] = asset_key

    return state


def build_first_validate_questions(
    *,
    pilot_region: str,
    has_caption: bool,
    has_thumbnail: bool,
) -> dict[str, Question]:
    questions: dict[str, Question] = {}

    if has_caption and has_thumbnail:
        questions["thumbnail_matches_caption"] = Noul(
            instructions=(
                "Does the image referenced in `thumbnail` visually match or support "
                "the event, condition, or complaint described in `caption`?"
            )
        )

    if has_thumbnail:
        questions["thumbnail_actionable"] = Noul(
            instructions=(
                # "Does the image referenced in `thumbnail` depict a real public "
                # "infrastructure hazard, public service failure, or alleged official/legal "
                # f"violation relevant for follow-up in {pilot_region} (not an ad, meme, or unrelated selfie)?"
                f"Does the image referenced in `thumbnail` located in {pilot_region} (not an ad, meme, or unrelated selfie)?"
            )
        )

    if has_caption:
        questions["caption_actionable"] = Noul(
            instructions=(
                "Does `caption` report a concrete, actionable public complaint, "
                "infrastructure/service issue, or alleged official/legal violation "
                f"that warrants government or law-enforcement follow-up in {pilot_region}?"
            )
        )
        questions["caption_has_context_and_location"] = Noul(
            instructions=(
                "Does `caption` describe a real-world incident context and include "
                "location cues (such as kecamatan, kelurahan, street name, landmark, "
                f"or area) relevant to {pilot_region}?"
            )
        )

    if has_caption or has_thumbnail:
        questions["complaint_category"] = Choice(
            instructions=(
                "Classify this social media post into the most appropriate Eval Grand "
                "intake category based on the available caption and/or thumbnail."
            ),
            criteria=COMPLAINT_CATEGORY_CRITERIA,
        )

    return questions


def extract_first_validate_scores(response: DecisionResponse) -> FirstValidateScores:
    category_ans = response.get_choice("complaint_category")
    return FirstValidateScores(
        thumbnail_matches_caption=response.get_noul("thumbnail_matches_caption"),
        thumbnail_actionable=response.get_noul("thumbnail_actionable"),
        caption_actionable=response.get_noul("caption_actionable"),
        caption_has_context_and_location=response.get_noul("caption_has_context_and_location"),
        complaint_category=category_ans.choice if category_ans else None,
        complaint_category_confidence=category_ans.confidence if category_ans else None,
        complaint_category_probabilities=(
            dict(category_ans.probabilities) if category_ans else {}
        ),
    )


def evaluate_first_validate_gate(
    scores: FirstValidateScores,
    cfg: FirstValidateCriteriaConfig,
    *,
    has_caption: bool,
    has_thumbnail: bool,
) -> tuple[bool, str]:
    if not has_caption and not has_thumbnail:
        return False, "Both caption and thumbnail are missing"

    caption_ok = has_caption and (scores.caption_actionable or 0.0) >= cfg.min_actionable
    thumb_ok = has_thumbnail and (scores.thumbnail_actionable or 0.0) >= cfg.min_actionable

    if not (caption_ok or thumb_ok):
        return (
            False,
            (
                f"Post is not actionable (caption={scores.caption_actionable}, "
                f"thumbnail={scores.thumbnail_actionable}, min={cfg.min_actionable})"
            ),
        )

    if scores.complaint_category == "not_actionable":
        return (
            False,
            f"Post classified as not_actionable (confidence={scores.complaint_category_confidence})",
        )

    if has_caption and has_thumbnail:
        match_score = scores.thumbnail_matches_caption or 0.0
        if match_score < cfg.min_thumbnail_match:
            return (
                False,
                (
                    f"Thumbnail does not match caption "
                    f"({match_score:.2f} < {cfg.min_thumbnail_match:.2f})"
                ),
            )

    if cfg.require_location_in_caption:
        if not has_caption:
            return False, "Caption is missing while AI_FIRST_VALIDATE_REQUIRE_LOCATION=true"
        loc_score = scores.caption_has_context_and_location or 0.0
        if loc_score < cfg.min_location_context:
            return (
                False,
                (
                    f"Caption lacks required location/context "
                    f"({loc_score:.2f} < {cfg.min_location_context:.2f})"
                ),
            )

    return True, "Passed 2A First Validate criteria"


def build_second_validate_state(
    extraction: OsintExtractionResult,
    post: PostPayload,
    *,
    pilot_region: str,
) -> dict[str, Any]:
    """Build Jev 1.14 input state from Harness output + non-viral evidence counts.

    Intentionally excludes engagement/virality metrics (e.g. `like_count`) to uphold
    Eval Grand's Anti-'No Viral No Justice' priority scoring principle.
    """
    frames = (post.data.thumbnail_frames or []) if post.data else []
    comments = (post.data.comments or []) if post.data else []
    ocr_count = sum(1 for f in frames if (f.context or "").strip())

    return {
        "pilot_region": pilot_region,
        "source": (post.source or "unknown").strip() or "unknown",
        "osint_extraction": extraction.model_dump(),
        "evidence_signals": {
            "frame_count": len(frames),
            "comment_count": len(comments),
            "ocr_text_count": ocr_count,
            "corroborating_source_count": len(extraction.sources),
            "authority_count": len(extraction.authorities),
            "has_authority_response": any(
                bool((a.response or "").strip()) for a in extraction.authorities
            ),
        },
    }


def build_second_validate_questions(*, pilot_region: str) -> dict[str, Question]:
    """Build Jev 1.14 calibrated questions for Pilar 2B priority scoring."""
    return {
        "urgency_impact": Noul(
            instructions=(
                "Based on `osint_extraction` (context, category, location, authorities, "
                f"sensitivity_tier) in {pilot_region}, how urgent and impactful is this "
                "incident? Score higher for life-safety risks, major infrastructure "
                "disruption, natural disasters, large affected populations, or serious "
                "alleged legal/official violations — completely ignoring social media virality."
            )
        ),
        "evidence_completeness": Noul(
            instructions=(
                "Based on `osint_extraction` and `evidence_signals`, how complete, "
                "specific, and corroborated is the evidence? Score higher when location "
                "(provinsi/regency/type/kecamatan/jalan), event date, factual context, responsible "
                "authorities, and external web sources are clearly established."
            )
        ),
    }


def extract_second_validate_priority(
    response: DecisionResponse,
) -> SecondValidatePriorityScores:
    """Compute composite 2B `priority_score` (0.0-1.0) from Jev 1.14 answers."""
    urgency = response.get_noul("urgency_impact")
    evidence = response.get_noul("evidence_completeness")

    if urgency is not None and evidence is not None:
        composite = 0.65 * urgency + 0.35 * evidence
    elif urgency is not None:
        composite = urgency
    elif evidence is not None:
        composite = evidence
    else:
        composite = 0.0

    clamped = round(max(0.0, min(1.0, composite)), 4)
    return SecondValidatePriorityScores(
        urgency_impact=urgency,
        evidence_completeness=evidence,
        priority_score=clamped,
    )


def evaluate_second_validate_gate(
    extraction: OsintExtractionResult,
    priority: SecondValidatePriorityScores,
) -> tuple[
    Literal["auto_publish", "human_verifier", "needs_more_evidence", "reject"],
    str,
]:
    """Deterministic Pilar 2B Tiered Confidence Publishing Gate."""
    if not extraction.is_genuine_complaint:
        return "reject", "Rejected: not a genuine public complaint (sarcasm, spam, or opinion)"

    if not extraction.is_recent_incident:
        return "reject", "Rejected: old repost / not a recent incident"

    if extraction.sensitivity_tier == "sensitive_legal":
        return (
            "human_verifier",
            "Routed to independent human verifier: sensitive/legal tier requires review",
        )

    if extraction.sensitivity_tier == "needs_evidence" or extraction.confidence == "low":
        return (
            "needs_more_evidence",
            (
                f"Held in needs_more_evidence queue: sensitivity_tier="
                f"{extraction.sensitivity_tier}, confidence={extraction.confidence}"
            ),
        )

    if extraction.confidence == "medium":
        return (
            "human_verifier",
            "Routed to independent human verifier: medium verification confidence",
        )

    return (
        "auto_publish",
        (
            f"Auto-published: public_service tier with high confidence "
            f"(priority_score={priority.priority_score:.2f})"
        ),
    )
