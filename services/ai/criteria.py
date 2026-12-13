from __future__ import annotations

from typing import Any, Optional

from .config import FirstValidateCriteriaConfig
from .decision.types import Choice, DecisionResponse, Noul, Question
from .schemas import FirstValidateScores, PostPayload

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
