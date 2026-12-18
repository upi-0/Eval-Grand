---
description: Architectural guardrails and testing conventions for services/ai
---

# `services/ai` Guidelines

## Deterministic Validation Guardrails
- **Never rely solely on LLM booleans for hard cutoffs:** Temporal and numeric constraints (such as `AI_MAX_INCIDENT_AGE_DAYS`, default `3`) must be enforced deterministically in Python (`check_date_recency` against UTC now), in addition to injecting `current_date_utc` and the threshold into agent prompts.
- **Enforce recency at both 2A and 2B:** `instagram:tags` posts arrive at `first_validate` (2A) without `taken_at` or `caption` (populated later in `crawler-fulfill`). Always enforce recency at:
  1. **2A (`first_validate`)**: early-reject when `post.taken_at` is present and exceeds `max_incident_age_days`.
  2. **2B (`second_validate`)**: pre-OSINT fast-fail on `post.taken_at` (before invoking `agy` or Jev 1.14), plus strict post-OSINT gate on `extraction.date` (missing/unparseable or older than `max_incident_age_days` -> `reject`).

## Decision API Wire Formats (`services/ai/decision/`)
- **Do not assume every `/decisions` endpoint uses OpenAI format.** `DecisionClient` supports three distinct wire formats:
  1. **NanoGPT / Perplexity / Clef** (`nano-gpt.com`, `perplexity.ai`, `pplx-decider`, `clef` — checked *before* `"jev"` in model name so `typesafe/jev-1.14` on NanoGPT uses this format): `state` + `questions` dict (never `input`, `assets`, or `TypeSafe-Danger-Zone-Images`). Pass images inline inside a `state` JSON array of plain strings and `{"type": "image_url", "image_url": {"url": "data:..."}}` parts, bounded to `<= 512x512` px and `<= 240,000` base64 chars. Note that `perplexity-ai/pplx-decider-v1.3` on NanoGPT is text-only (`Image input: No`), whereas `typesafe/jev-1.14`, `perplexity/pplx-decider-v1.2`, and `cloudflare/clef` accept inline images.
  2. **TypeSafe / SystemOne / Jev** (`/v1/systemone`, `/api/alpha/decisions`, or `jev` models on non-NanoGPT endpoints): `state` + `questions` dict + `assets` dict + `TypeSafe-Danger-Zone-Images: true` header.
  3. **OpenAI Decisions** (other `/decisions` endpoints, e.g. `gpt-6-luna-decisions`): `input` (`input_text` + `input_image`) + `questions` list (`predicate` / `choices` / `levels`).
- **Tolerant response parsing (`types.py`):** Support both `probabilities` and `scores` on choice answers, `noul`/`probability`/`yes_no` on binary answers, and `input_tokens`/`prompt_tokens` in `usage`.

## Testing Conventions
- Run unit tests with: `.venv/bin/python -m unittest discover -s services/ai/tests -v`
- Use dynamic recent dates or explicit `now=` injection in validation test fixtures so tests do not rot as wall-clock time advances.
- Note: `test_mp4_video_frame_extraction_and_short_video_fallback` requires `ffmpeg`, which is installed in the Docker image rather than the host environment.
