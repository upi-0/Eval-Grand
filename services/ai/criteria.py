from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Literal, Optional

from .config import FirstValidateCriteriaConfig
from .decision.types import Choice, DecisionResponse, Noul, Question
from .schemas import (
    AuditAuthorityMessageRequest,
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


def parse_iso_date(raw: Optional[str]) -> Optional[date]:
    """Parse an ISO-8601 date (`YYYY-MM-DD`) or timestamp into a UTC calendar `date`."""
    cleaned = (raw or "").strip()
    if not cleaned:
        return None

    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        try:
            return date.fromisoformat(cleaned)
        except ValueError:
            return None

    normalized = cleaned[:-1] + "+00:00" if cleaned.endswith(("Z", "z")) else cleaned
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        # Fallback for timestamps with trailing text or date prefix
        if len(cleaned) >= 10:
            try:
                return date.fromisoformat(cleaned[:10])
            except ValueError:
                return None
        return None

    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).date()
    return dt.date()


def check_date_recency(
    raw_date: Optional[str],
    *,
    max_age_days: int = 3,
    now: Optional[datetime] = None,
    require_date: bool = False,
    label: str = "incident date",
) -> tuple[bool, str, Optional[date]]:
    """Deterministically verify that `raw_date` is within `max_age_days` of `now` (UTC)."""
    ref_dt = now if now is not None else datetime.now(timezone.utc)
    if ref_dt.tzinfo is not None:
        today = ref_dt.astimezone(timezone.utc).date()
    else:
        today = ref_dt.date()

    parsed = parse_iso_date(raw_date)
    if parsed is None:
        if require_date:
            return False, f"Missing or unparseable {label}", None
        return True, "", None

    age_days = (today - parsed).days
    if age_days > max_age_days:
        return (
            False,
            (
                f"Outdated {label} {parsed.isoformat()} "
                f"({age_days} days old > max {max_age_days} days)"
            ),
            parsed,
        )

    return True, "", parsed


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

    metadata = post.metadata or {}
    meta_query = metadata.get("query")
    if isinstance(meta_query, str) and meta_query.strip():
        state["query"] = meta_query.strip()
    meta_alt_text = metadata.get("alt_text")
    if isinstance(meta_alt_text, str) and meta_alt_text.strip():
        state["alt_text"] = meta_alt_text.strip()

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
                "Does the attached thumbnail image visually match or support "
                "the event, condition, or complaint described in `caption`?"
            )
        )

    if has_thumbnail:
        questions["thumbnail_actionable"] = Noul(
            instructions=(
                "Does the attached thumbnail image depict a real public "
                "infrastructure hazard, public service failure, or alleged official/legal "
                f"violation relevant for follow-up in {pilot_region} (not an ad, meme, "
                "generic warning poster, or unrelated selfie)?"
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
    *,
    max_age_days: int = 3,
    now: Optional[datetime] = None,
    taken_at: Optional[str] = None,
) -> tuple[
    Literal["auto_publish", "human_verifier", "needs_more_evidence", "reject"],
    str,
]:
    """Deterministic Pilar 2B Tiered Confidence Publishing Gate."""
    if not extraction.is_genuine_complaint:
        return "reject", "Rejected: not a genuine public complaint (sarcasm, spam, or opinion)"

    if not extraction.is_recent_incident:
        return "reject", "Rejected: old repost / not a recent incident"

    date_ok, date_reason, _ = check_date_recency(
        extraction.date,
        max_age_days=max_age_days,
        now=now,
        require_date=True,
        label="incident date",
    )
    if not date_ok:
        return "reject", f"Rejected: {date_reason}"

    if taken_at:
        taken_ok, taken_reason, _ = check_date_recency(
            taken_at,
            max_age_days=max_age_days,
            now=now,
            require_date=False,
            label="post taken_at",
        )
        if not taken_ok:
            return "reject", f"Rejected: {taken_reason}"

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


def build_authority_audit_state(req: AuditAuthorityMessageRequest) -> dict[str, Any]:
    """Build Jev 1.14 input state for auditing an official OPD/authority response."""
    state: dict[str, Any] = {
        "public_id": req.public_id,
        "authority_name": req.authority_name,
        "sensitivity_tier": req.sensitivity_tier,
        "report_context": req.report_context,
        "message": req.message,
        "requested_resolution": req.requested_resolution,
    }
    if req.proof_of_action_note:
        state["proof_of_action_note"] = req.proof_of_action_note
    if req.proof_of_action_media_bob:
        state["has_proof_of_action_media"] = True
    if req.procedural_status:
        state["procedural_status"] = req.procedural_status
    if req.registration_number:
        state["registration_number"] = req.registration_number
    return state


def build_authority_audit_questions(*, sensitivity_tier: str) -> dict[str, Question]:
    """Build Jev 1.14 Noul questions to evaluate whether an OPD reply is substantive."""
    questions: dict[str, Question] = {
        "has_concrete_action_plan": Noul(
            instructions=(
                "Does the authority's `message` (and optional `proof_of_action_note`) specify "
                "a concrete, verifiable action already taken or planned to address `report_context`, "
                "rather than a vague acknowledgment?"
            )
        ),
        "has_schedule_or_timeframe": Noul(
            instructions=(
                "Does the authority's `message` include a clear schedule, deadline, date, or "
                "timeframe for field inspection, repair, or procedural follow-up?"
            )
        ),
        "has_responsible_unit_or_pic": Noul(
            instructions=(
                "Does the authority's `message` identify a specific responsible unit, division, "
                "field team, or person-in-charge (PIC) handling the follow-up?"
            )
        ),
        "is_normative_template": Noul(
            instructions=(
                "Is the authority's `message` merely a generic, normative boilerplate template "
                "(e.g., 'terima kasih atas laporannya, akan kami tindak lanjuti / koordinasikan') "
                "without concrete operational details?"
            )
        ),
    }
    if sensitivity_tier == "sensitive_legal":
        questions["has_due_process_clarity"] = Noul(
            instructions=(
                "Because `sensitivity_tier` is `sensitive_legal`, does the authority's `message` "
                "(together with `procedural_status` and `registration_number` if present) clearly "
                "communicate lawful due-process steps, case registration, or formal investigation "
                "handling while respecting legal confidentiality?"
            )
        )
    return questions


def evaluate_authority_audit(
    req: AuditAuthorityMessageRequest,
    response: DecisionResponse,
) -> tuple[bool, str, list[str], str, dict[str, Any]]:
    """Deterministically derive Indonesian audit verdict from Jev 1.14 scores.

    Returns:
        (audit_is_substantive, audit_label, audit_missing_elements, audit_explanation, scores)
    """
    action_plan = response.get_noul("has_concrete_action_plan") or 0.0
    schedule = response.get_noul("has_schedule_or_timeframe") or 0.0
    unit_pic = response.get_noul("has_responsible_unit_or_pic") or 0.0
    normative = response.get_noul("is_normative_template") or 0.0
    due_process = (
        response.get_noul("has_due_process_clarity")
        if req.sensitivity_tier == "sensitive_legal"
        else None
    )

    scores: dict[str, Any] = {
        "has_concrete_action_plan": round(action_plan, 4),
        "has_schedule_or_timeframe": round(schedule, 4),
        "has_responsible_unit_or_pic": round(unit_pic, 4),
        "is_normative_template": round(normative, 4),
    }
    if due_process is not None:
        scores["has_due_process_clarity"] = round(due_process, 4)

    missing: list[str] = []
    if action_plan < 0.55:
        missing.append("rencana aksi konkret")
    if schedule < 0.50:
        missing.append("jadwal atau tenggat waktu tindak lanjut")
    if unit_pic < 0.50:
        missing.append("unit pelaksana atau penanggung jawab (PIC)")

    if req.sensitivity_tier == "sensitive_legal":
        has_proc_meta = bool((req.procedural_status or "").strip() or (req.registration_number or "").strip())
        due_ok = (due_process or 0.0) >= 0.55 or (has_proc_meta and (due_process or 0.0) >= 0.45)
        if not due_ok:
            missing.append("kejelasan status prosedural atau nomor registrasi penanganan")
        is_substantive = (
            normative < 0.65
            and due_ok
            and (action_plan >= 0.55 or unit_pic >= 0.50)
        )
    else:
        is_substantive = (
            normative < 0.65
            and action_plan >= 0.55
            and (schedule >= 0.50 or unit_pic >= 0.50)
        )

    if is_substantive:
        if req.sensitivity_tier == "sensitive_legal":
            label = "Respons Prosedural Substantif"
            explanation = (
                f"Respons dari {req.authority_name} dinilai substantif secara prosedural "
                "karena memuat langkah penanganan sesuai koridor hukum serta kejelasan tindak lanjut."
            )
        elif not missing:
            label = "Respons Substantif Lengkap"
            explanation = (
                f"Respons dari {req.authority_name} dinilai substantif dan lengkap karena "
                "memuat rencana aksi konkret, jadwal tindak lanjut, serta unit/PIC yang jelas."
            )
        else:
            label = "Respons Substantif"
            explanation = (
                f"Respons dari {req.authority_name} dinilai substantif karena memuat langkah "
                f"tindak lanjut konkret, meski masih dapat dilengkapi dengan: {', '.join(missing)}."
            )
    else:
        if normative >= 0.65:
            label = "Respons Normatif / Template"
            explanation = (
                f"Respons dari {req.authority_name} terdeteksi bersifat normatif/template "
                f"tanpa rincian operasional yang dapat diverifikasi. Elemen yang belum ada: "
                f"{', '.join(missing) if missing else 'rincian tindak lanjut konkret'}."
            )
        else:
            label = "Respons Belum Substantif"
            explanation = (
                f"Respons dari {req.authority_name} belum memenuhi kriteria substantif karena "
                f"belum menyertakan: {', '.join(missing) if missing else 'rincian tindak lanjut konkret'}."
            )

    return is_substantive, label, missing, explanation, scores
