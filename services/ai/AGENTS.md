---
description: Architectural guardrails and testing conventions for services/ai
---

# `services/ai` Guidelines

## Deterministic Validation Guardrails
- **Never rely solely on LLM booleans for hard cutoffs:** Temporal and numeric constraints (such as `AI_MAX_INCIDENT_AGE_DAYS`, default `3`) must be enforced deterministically in Python (`check_date_recency` against UTC now), in addition to injecting `current_date_utc` and the threshold into agent prompts.
- **Enforce recency at both 2A and 2B:** `instagram:tags` posts arrive at `first_validate` (2A) without `taken_at` or `caption` (populated later in `crawler-fulfill`). Always enforce recency at:
  1. **2A (`first_validate`)**: early-reject when `post.taken_at` is present and exceeds `max_incident_age_days`.
  2. **2B (`second_validate`)**: pre-OSINT fast-fail on `post.taken_at` (before invoking `agy` or Jev 1.14), plus strict post-OSINT gate on `extraction.date` (missing/unparseable or older than `max_incident_age_days` -> `reject`).

## Testing Conventions
- Run unit tests with: `.venv/bin/python -m unittest discover -s services/ai/tests -v`
- Use dynamic recent dates or explicit `now=` injection in validation test fixtures so tests do not rot as wall-clock time advances.
- Note: `test_mp4_video_frame_extraction_and_short_video_fallback` requires `ffmpeg`, which is installed in the Docker image rather than the host environment.
