# Service Pipeline Flowchart (Crawler, Browser, AI -> Core)

This document illustrates the end-to-end message and data flow between **`services/crawler`**, **`services/browser`**, and **`services/ai`**, ending at **`services/core`** as the tail.

```mermaid
flowchart TD
    Trigger(["Job Trigger: target + tags"]) -->|"RMQ: crawler.gather"| C_Gather

    subgraph Crawler["Crawler Service (services/crawler)"]
        C_Gather["Gather Worker\nBuild target tag URLs + cookies\nSet continue_to = crawler.scrape"]
        C_Scrape["Scrape Worker\nFetch HTML from BlockObject\nParse posts via platform scraper"]
        C_Fulfill["Fulfill Worker (Pilar 1B)\nFetch metadata & comments (yt-dlp)\nExtract up to 3 frames (thumb + 2 video via ffmpeg)\nUpload frames to BlockObject & run OCR"]
    end

    subgraph Browser["Browser Service (services/browser)"]
        B_Load["Load Page Worker\nRender URLs with Selenium + scroll\nSave raw HTML to BlockObject"]
    end

    subgraph AI["AI Service (services/ai)"]
        A_1_Dedup{"First Validate (Pilar 2A)\nDuplicate URL in SQLite?"}
        A_1_Skip(["Skip & ACK"])
        A_1_Eval["Prepare Thumbnail & Evaluate (Jev 1.14)\nMatch, Actionable, Location, Category"]
        A_1_Gate{"Passed 2A Gate?"}
        A_1_Reject(["Save 'rejected' in SQLite\nStop & ACK"])
        A_1_Pass["Upload Thumbnail to BlockObject\nSave 'matched' in SQLite"]

        A_2_Dedup{"Second Validate (Pilar 2B)\nAlready 2B validated?"}
        A_2_Skip(["Skip & ACK"])
        A_2_Harness["Stage 1: OSINT Harness (agy / osint-extractor)\nFuse caption, comments, OCR & frames\nExtract location, date, authorities & redact PII"]
        A_2_Decide["Stage 2: Priority Scoring (Jev 1.14)\nCompute non-viral priority_score\n(urgency_impact + evidence_completeness)"]
        A_2_Gate["Tiered Confidence Gate\nauto_publish | human_verifier\nneeds_more_evidence | reject\nUpdate SQLite"]
    end

    subgraph Core["Core Service (Tail)"]
        Core_Tail(["Core Service\nConsumes CoreReportPayload\n(post + validations + osint)"])
    end

    %% Cross-service RabbitMQ handoffs
    C_Gather -->|"RMQ: browser.load_page"| B_Load
    B_Load -->|"RMQ: crawler.scrape\n(url, html BoB key, cookie)"| C_Scrape
    C_Scrape -->|"RMQ: ai.first_validate\n(PostInformation)"| A_1_Dedup

    %% AI 2A internal flow
    A_1_Dedup -->|"Yes"| A_1_Skip
    A_1_Dedup -->|"No"| A_1_Eval
    A_1_Eval --> A_1_Gate
    A_1_Gate -->|"No"| A_1_Reject
    A_1_Gate -->|"Yes"| A_1_Pass

    %% AI 2A -> Crawler 1B -> AI 2B
    A_1_Pass -->|"RMQ: crawler.fulfill\n(PostInformation + 2A summary)"| C_Fulfill
    C_Fulfill -->|"RMQ: ai.second_validate\n(Enriched PostInformation)"| A_2_Dedup

    %% AI 2B internal flow
    A_2_Dedup -->|"Yes"| A_2_Skip
    A_2_Dedup -->|"No"| A_2_Harness
    A_2_Harness --> A_2_Decide
    A_2_Decide --> A_2_Gate

    %% Tail handoff to Core Service
    A_2_Gate -->|"RMQ: core.report\n(CoreReportPayload)"| Core_Tail

    %% Service styling
    classDef crawler fill:#e8f4fd,stroke:#1f77b4,color:#0b2e4a
    classDef browser fill:#fff3e0,stroke:#ef6c00,color:#4a2100
    classDef ai fill:#f3e5f5,stroke:#7b1fa2,color:#310a42
    classDef core fill:#e8f5e9,stroke:#2e7d32,color:#103813

    class C_Gather,C_Scrape,C_Fulfill crawler
    class B_Load browser
    class A_1_Dedup,A_1_Skip,A_1_Eval,A_1_Gate,A_1_Reject,A_1_Pass,A_2_Dedup,A_2_Skip,A_2_Harness,A_2_Decide,A_2_Gate ai
    class Core_Tail core
```

## RabbitMQ Handoff Summary

| Step | Producer | Exchange | Routing Key | Consumer | Payload |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Trigger / Scheduler | `crawler` | `gather` | `services/crawler` (`gather`) | `{target, tags}` |
| 2 | `services/crawler` (`gather`) | `browser` | `load_page` | `services/browser` | `{target, urls, cookie, continue_to}` |
| 3 | `services/browser` | `crawler` | `scrape` | `services/crawler` (`scrape`) | `{target, url, html (BoB key), cookie}` |
| 4 | `services/crawler` (`scrape`) | `ai` | `first_validate` | `services/ai` (`first_validate`) | Raw `PostInformation` |
| 5 | `services/ai` (`first_validate`) | `crawler` | `fulfill` | `services/crawler` (`fulfill`) | Matched `PostInformation` + `thumbnail_bob` + 2A summary |
| 6 | `services/crawler` (`fulfill`) | `ai` | `second_validate` | `services/ai` (`second_validate`) | Enriched `PostInformation` (frames, OCR, comments, metadata) |
| 7 | `services/ai` (`second_validate`) | `core` | `report` | `services/core` *(Tail)* | `CoreReportPayload` (`post`, `validations`, `osint`) |
