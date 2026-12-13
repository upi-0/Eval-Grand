# Decision Models & TypeSafe AI Jev 1.14

> Technical reference for **Decision Models ("System One" Models)** and how **Eval Grand (`services/ai`)** uses **TypeSafe AI's Jev 1.14** for fast, calibrated classification in **Pilar 2A (`first_validate`)** and **Pilar 2B (`second_validate`)**.

---

## 1. What Is a Decision Model ("System One" Model)?

Traditional Large Language Models (LLMs) are **autoregressive generative models**: they predict one text token at a time to produce prose. Using a generative LLM for classification, routing, or gating ("LLM-as-a-judge") introduces latency, prompt-brittleness, regex/JSON parsing failures, and uncalibrated confidence.

**Decision Models** (marketed by TypeSafe AI as **"System One" models**) are **non-generative, discriminative AI models** purpose-built to evaluate a shared input `state` (text, JSON, or images) against a set of predefined, typed questions and return **strictly structured decisions with calibrated probabilities**.

### Why Jev 1.14 Is a Game-Changer for Classification

| Dimension | Generative LLM (Chat Completions) | Decision Model (Jev 1.14) |
| :--- | :--- | :--- |
| **Output** | Free-form text tokens (requires JSON mode / regex parsing) | Strict typed primitives (`noul`, `choice`, `score`, `box`) |
| **Hallucination of Prose** | Possible | **Zero** (no free-form text generation) |
| **Calibration** | Verbalized confidence is poorly calibrated | Native **calibrated probability distributions** (`0.0–1.0`) |
| **Latency** | Higher (scales with output token length) | Low median latency (~100–350 ms) |
| **Context Window** | Varies | 64k tokens default (up to 262k experimental long-context) |
| **Batching Judgments** | Multiple prompts or fragile multi-key JSON | Evaluates multiple typed `questions` over one shared `state` in a single request |

---

## 2. TypeSafe AI Jev 1.14 Overview

- **Release:** October 14, 2026 (TypeSafe AI)
- **Model IDs:**
  - TypeSafe AI Direct: `jev-1.14` (or `jev-latest`)
  - OpenRouter: `typesafe/jev-1.14` (or `typesafe/jev-1.14.0`)
- **Core Request Model:** Every request provides:
  1. `model`: Target Jev model identifier.
  2. `state`: Shared context — can be a string, array, or structured JSON object.
  3. `questions`: A map of custom question keys to typed question primitives.
  4. `assets` *(optional)*: Base64-encoded image payloads referenced by key inside `state`, `instructions`, or `criteria`.

---

## 3. The 4 Question Primitives

Jev 1.14 supports four typed judgment primitives:

### 3.1 `noul` (Binary Probability)
Evaluates whether a specific statement or assertion about `state` is true. Returns a continuous calibrated probability in `[0.0, 1.0]` representing the likelihood of **"Yes"**.

```json
{
  "is_actionable": {
    "type": "noul",
    "instructions": "Does the caption describe a concrete public infrastructure hazard or government service complaint?"
  }
}
```
Response:
```json
{
  "type": "noul",
  "noul": 0.91
}
```

### 3.2 `choice` (Discrete Classification / Routing)
Selects one option from a predefined `criteria` map and returns the winning key, a full probability distribution across all options, and a `confidence` metric.

```json
{
  "complaint_category": {
    "type": "choice",
    "instructions": "Classify the post into the most appropriate Eval Grand category.",
    "criteria": {
      "public_infrastructure": "Damaged roads, bridges, streetlights, drainage, floods, or public facilities.",
      "public_service": "Healthcare, education, licensing, or local government service failures.",
      "legal_apparatus": "Alleged extortion (pungli), abuse of authority, or misconduct by officials/APH.",
      "not_actionable": "Ads, memes, entertainment, personal posts, or spam."
    }
  }
}
```
Response:
```json
{
  "type": "choice",
  "choice": "public_infrastructure",
  "probabilities": {
    "public_infrastructure": 0.89,
    "public_service": 0.06,
    "legal_apparatus": 0.03,
    "not_actionable": 0.02
  },
  "confidence": 0.88
}
```

### 3.3 `score` (Ordered Rubric / Severity Scale)
Places `state` onto an ordered scale defined either by a sequential `criteria` list (lowest to highest) or `min_value`/`max_value` bounds.

```json
{
  "urgency_level": {
    "type": "score",
    "instructions": "Rate the public safety urgency of the reported issue.",
    "criteria": [
      "Low impact cosmetic issue",
      "Moderate disruption to daily public activity",
      "High risk to public safety or critical infrastructure"
    ]
  }
}
```

### 3.4 `box` (Spatial Image Localization — New in Jev 1.14)
Analyzes referenced image `assets` and returns spatial bounding-box coordinates with confidence scores around targeted visual elements (e.g., damaged road section, license plate, or document region).

```json
{
  "damage_region": {
    "type": "box",
    "instructions": "Locate the visibly damaged road or pothole in `thumb_01`."
  }
}
```

---

## 4. Multimodal Image Assets

Jev 1.14 supports image inputs via the `assets` dictionary:

- **Required HTTP Header:** `TypeSafe-Danger-Zone-Images: true`
- **Supported Formats:** `"png"`, `"jpg"`, or `"jpeg"` (other formats such as `webp` should be converted to JPEG before encoding).
- **Dimensions & Size Limits (Client-Side Normalization Required):** Jev 1.14 does **not** auto-resize images and rejects invalid dimensions with HTTP `400`:
  - Each side (width and height) must be within **`280–1568` px** (minimum total area `78,400` px²). Standard Instagram Reels thumbnails (`1080×1920`) exceed `1568` px and will fail unless downscaled.
  - Decoded image size must be **`<= 16 MiB`**.
  - `services/ai/media.py` (`fetch_and_prepare_jev_image`) automatically applies EXIF transposition, proportional downscaling/upscaling (or letterboxing for extreme aspect ratios > 5.6:1), and format normalization before base64 encoding.
- **Encoding:** Standard base64 string **without** a `data:image/...;base64,` URI prefix.
- **Reference Matching:** Each key in `assets` (e.g., `"thumb_01"`) acts as a plain-text placeholder token embedded in `state`, `instructions`, or `criteria`.

```json
{
  "model": "jev-1.14",
  "state": {
    "caption": "Jalan berlubang parah di Kecamatan Coblong, sudah 2 motor jatuh.",
    "thumbnail": "thumb_01"
  },
  "assets": {
    "thumb_01": {
      "type": "image",
      "format": "jpg",
      "data_base64": "/9j/4AAQSkZJRgABAQEASABIAAD..."
    }
  },
  "questions": {
    "thumbnail_matches_caption": {
      "type": "noul",
      "instructions": "Does the image `thumb_01` visually match the incident described in `caption`?"
    }
  }
}
```

---

## 5. Provider Endpoints

### TypeSafe AI Direct API
- **Endpoint:** `POST https://api.typesafe.ai/v1/systemone`
- **Headers:**
  - `Authorization: Bearer $TYPESAFE_API_KEY`
  - `Content-Type: application/json`
  - `TypeSafe-Danger-Zone-Images: true` *(when `assets` is present)*
- **Model:** `"jev-1.14"` (or `"jev-latest"`)

### OpenRouter Decisions API
- **Endpoint:** `POST https://openrouter.ai/api/alpha/decisions`
- **Headers:**
  - `Authorization: Bearer $OPENROUTER_API_KEY`
  - `Content-Type: application/json`
  - `TypeSafe-Danger-Zone-Images: true` *(when `assets` is present)*
- **Model:** `"typesafe/jev-1.14"`

> **Important:** Because Jev 1.14 is a non-generative decision model, **do not** send requests to OpenRouter's `/api/v1/chat/completions` endpoint — it will reject the request with HTTP `400`.

---

## 6. How Eval Grand Uses Jev 1.14 (`services/ai`)

Eval Grand implements a custom, provider-agnostic `requests`-based client in [`services/ai/decision/`](../services/ai/decision/) (`DecisionClient`) configured via:
- `AI_DECISION_BASEURL` (e.g., `https://api.typesafe.ai`, `https://openrouter.ai`, or any custom proxy/host)
- `AI_DECISION_ENDPOINT` (`systemone` -> `/v1/systemone`, `decisions` -> `/api/alpha/decisions`, or any custom relative path)
- `AI_DECISION_API_KEY` and `AI_DECISION_MODEL`

### Pilar 2A: `first_validate` (Implemented Now)
1. Receives raw `PostInformation` from `services/crawler/scripts/scrape.py` via RabbitMQ (`exchange="ai"`, `routing_key="first_validate"`).
2. Deduplicates by `url` against `ValidationRepository` (`services/ai/storage.py`).
3. Downloads the thumbnail URL in-memory and encodes it as a base64 `ImageAsset` (converting `webp` -> `jpg` via Pillow when needed).
4. Evaluates all applicable 2A checks in **one** Jev 1.14 request:
   - `thumbnail_matches_caption` (`noul`, when both caption and thumbnail exist)
   - `thumbnail_actionable` (`noul`, when thumbnail exists)
   - `caption_actionable` (`noul`, when caption exists)
   - `caption_has_context_and_location` (`noul`, when caption exists)
   - `complaint_category` (`choice`)
5. **If matched:** uploads the thumbnail to `BlockObject`, persists `matched` in SQLite, and forwards the post to `exchange="crawler"`, `routing_key="fulfill"` (Pilar 1B).
6. **If rejected:** persists `rejected` in SQLite without uploading to `BlockObject` or forwarding to 1B.

### Pilar 2B: `second_validate` (Planned Hybrid Architecture)
In 2B, `services/ai` will combine two complementary engines:
- **`DecisionClient` (Jev 1.14):** Fast calibrated classification for sensitivity tier (`public_service` vs `sensitive_legal`), OPD routing (`choice`), urgency (`score`), and repost/sarcasm checks (`noul`).
- **`AgyHarness` (`agy -p --output-format json --json-schema ...`):** Deep multi-comment reasoning, OCR frame fusion, PII redaction, and structured chronology synthesis validated against `SecondValidateResult`.
