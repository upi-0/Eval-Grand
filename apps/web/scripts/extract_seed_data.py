#!/usr/bin/env python3
"""Extract real second_validate CoreReportPayload records from validation.sqlite3 + core_input.json
and augment with 4 crafted governance/demo cases for apps/web.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from pathlib import Path
from typing import Any, Optional

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[3]
WEB_ROOT = Path(__file__).resolve().parents[1]
SQLITE_PATH = REPO_ROOT / "services/ai/data/validation.sqlite3"
CORE_INPUT_PATH = REPO_ROOT / "core_input.json"
CLEAN_CACHE_DIR = REPO_ROOT / "services/ai/data/cache/clean"
DEMO_MEDIA_DIR = WEB_ROOT / "public/demo-media"
OUT_JSON_PATH = WEB_ROOT / "src/data/seed-payloads.json"

TARGET_PROVINCES = {"Jawa Barat", "Banten", "DKI Jakarta", "Jawa Tengah"}

_REGENCY_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bKota\s+Administrasi\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)", re.I), "KOTA"),
    (re.compile(r"\bKabupaten\s+Administrasi\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)", re.I), "KABUPATEN"),
    (re.compile(r"\bKabupaten\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)", re.I), "KABUPATEN"),
    (re.compile(r"\bKota\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)", re.I), "KOTA"),
]

_STOP_WORDS = {"jawa", "barat", "tengah", "timur", "banten", "dki", "provinsi", "dan", "yang", "pada", "di"}


def _clean_candidate_regency(raw: str) -> str:
    tokens = raw.strip().split()
    if len(tokens) >= 2 and tokens[1].lower() in _STOP_WORDS:
        # Keep cardinal directions for Jakarta Timur / Selatan / Barat / Utara / Pusat, etc.
        if tokens[0].lower() != "jakarta":
            tokens = [tokens[0]]
    return " ".join(tokens).strip(" ,.;:()")


def _ensure_regency_fields(payload: dict[str, Any]) -> None:
    """Ensure legacy SQLite payloads have `location.regency` (bare name) and `location.type`."""
    sec = payload.get("validations", {}).get("second")
    if not isinstance(sec, dict):
        return
    loc = sec.get("location")
    if not isinstance(loc, dict):
        return

    existing_reg = (loc.get("regency") or "").strip()
    existing_type = loc.get("type")
    if existing_reg and existing_type in {"KOTA", "KABUPATEN"}:
        loc["regency"] = existing_reg
        loc["type"] = existing_type
        return

    # Infer from authorities[].name first (most authoritative), then context
    search_corpus: list[str] = []
    for auth in sec.get("authorities") or []:
        if isinstance(auth, dict) and auth.get("name"):
            search_corpus.append(str(auth["name"]))
    if sec.get("context"):
        search_corpus.append(str(sec["context"]))

    inferred_reg = ""
    inferred_type: Optional[str] = None
    for text in search_corpus:
        for pat, rtype in _REGENCY_PATTERNS:
            m = pat.search(text)
            if m:
                cand = _clean_candidate_regency(m.group(1))
                if cand:
                    inferred_reg = cand
                    inferred_type = rtype
                    break
        if inferred_reg:
            break

    loc["regency"] = inferred_reg
    loc["type"] = inferred_type if inferred_reg else None


def _slug_id(url: str, idx: int) -> str:
    h = hashlib.sha256(url.encode("utf-8")).hexdigest()[:8]
    return f"rep_{h}"


def _copy_frames_for_url(url: str, report_id: str) -> list[str]:
    h12 = hashlib.sha256(url.encode("utf-8")).hexdigest()[:12]
    clean_file = CLEAN_CACHE_DIR / f"post_{h12}_clean.json"
    if not clean_file.exists():
        return []
    try:
        clean_data = json.loads(clean_file.read_text(encoding="utf-8"))
    except Exception:
        return []
    local_images = clean_data.get("local_images") or []
    urls: list[str] = []
    for i, img_path_str in enumerate(local_images[:3]):
        src = Path(img_path_str)
        if not src.exists():
            continue
        out_name = f"{report_id}_f{i + 1}.jpg"
        out_path = DEMO_MEDIA_DIR / out_name
        try:
            with Image.open(src) as im:
                im = im.convert("RGB")
                if im.width > 960:
                    ratio = 960 / im.width
                    im = im.resize((960, max(1, int(im.height * ratio))), Image.Resampling.LANCZOS)
                im.save(out_path, format="JPEG", quality=82, optimize=True)
            urls.append(f"/demo-media/{out_name}")
        except Exception:
            continue
    return urls


def _make_placeholder_image(filename: str, title: str, subtitle: str, accent_rgb: tuple[int, int, int]) -> str:
    out_path = DEMO_MEDIA_DIR / filename
    w, h = 960, 600
    im = Image.new("RGB", (w, h), (238, 242, 247))
    draw = ImageDraw.Draw(im)
    # Subtle grid
    for x in range(0, w, 40):
        draw.line([(x, 0), (x, h)], fill=(226, 232, 240), width=1)
    for y in range(0, h, 40):
        draw.line([(0, y), (w, y)], fill=(226, 232, 240), width=1)
    # Top institutional bar
    draw.rectangle([0, 0, w, 14], fill=(30, 56, 114))
    draw.rectangle([0, 14, 340, 20], fill=(100, 195, 193))
    draw.rectangle([352, 14, 460, 20], fill=(232, 185, 49))
    # Central card frame
    draw.rounded_rectangle([72, 92, w - 72, h - 92], radius=14, fill=(255, 255, 255), outline=(220, 227, 238), width=2)
    draw.rectangle([72, 92, 82, h - 92], fill=accent_rgb)
    # Simulated redacted document/photo blocks
    draw.rounded_rectangle([118, 140, 420, 174], radius=6, fill=accent_rgb)
    draw.text((132, 150), title[:42], fill=(255, 255, 255))
    draw.text((118, 204), subtitle[:86], fill=(15, 26, 46))
    draw.rounded_rectangle([118, 252, w - 118, 390], radius=8, fill=(246, 248, 251), outline=(220, 227, 238), width=1)
    draw.text((144, 290), "MEDIA BUKTI LAPANGAN TEREDAKSI PII (SIMULASI DEMO)", fill=(70, 86, 114))
    draw.text((144, 322), "Identitas warga, wajah, dan plat nomor telah disamarkan oleh Pipeline 2B.", fill=(91, 107, 133))
    draw.rounded_rectangle([118, 420, 390, 464], radius=6, fill=(238, 242, 247))
    draw.text((134, 435), "VERIFIED BY EVAL GRAND OSINT + JEV 1.14", fill=(30, 56, 114))
    im.save(out_path, format="JPEG", quality=85, optimize=True)
    return f"/demo-media/{filename}"


def _build_synthetic_cases() -> list[dict[str, Any]]:
    img_due = _make_placeholder_image(
        "demo_sensitive_due.jpg",
        "SENSITIVE LEGAL // DUE PROCESS",
        "Dugaan Pungli Parkir & Perizinan — Coblong, Kota Bandung",
        (43, 61, 122),
    )
    img_ver = _make_placeholder_image(
        "demo_sensitive_queue.jpg",
        "VERIFIER GATE // HUMAN REVIEW",
        "Dugaan Penyalahgunaan Wewenang Pelayanan — Regol, Kota Bandung",
        (232, 185, 49),
    )
    img_norm = _make_placeholder_image(
        "demo_normative_road.jpg",
        "INFRASTRUKTUR // PRIORITAS 0.84",
        "Lubang Jalan Berbahaya (2 Likes -> Prioritas Tinggi) — Cicendo",
        (196, 37, 53),
    )
    img_over = _make_placeholder_image(
        "demo_overdue_drain.jpg",
        "SLA OVERDUE // AUTO-ESCALATED",
        "Saluran Drainase Ambles & Genangan — Gedebage, Kota Bandung",
        (196, 37, 53),
    )
    img_res = _make_placeholder_image(
        "demo_resolved_pju.jpg",
        "PROOF OF ACTION // SELESAI",
        "Perbaikan PJU & Pohon Tumbang — Sukajadi, Kota Bandung",
        (20, 99, 67),
    )

    return [
        {
            "report_id": "rep_normative_01",
            "frame_media_urls": [img_norm],
            "demo_sla_preset": "normative",
            "payload": {
                "post": {
                    "source": "instagram:tags",
                    "url": "https://www.instagram.com/p/DemoNormative01/",
                    "taken_at": "2026-12-14T06:20:00+00:00",
                    "caption": "Jalan berlubang dalam banget di dekat RS Hasan Sadikin, tadi pagi sudah 2 motor jatuh. Tolong diperbaiki sebelum ada korban lagi.",
                    "thumbnail_bob": "eg-dump/thumbnails/demo/normative_01.jpg",
                    "data": {
                        "thumbnail_frames": [
                            {
                                "frame_bob": "eg-dump/thumbnails/demo/normative_01.jpg",
                                "context": "JL PAJAJARAN CICENDO LUBANG DALAM 25CM BAHAYA PENGENDARA MOTOR",
                            }
                        ],
                        "comments": [
                            {
                                "post_id": "demo_norm_1",
                                "text": "Itu persis di Jalan Pajajaran Kecamatan Cicendo depan halte, kemarin malam juga ada ojol jatuh.",
                                "author": "warga_bandung_01",
                                "author_id": "991001",
                                "timestamp": "2026-12-14T07:05:00+00:00",
                                "like_count": 1,
                            }
                        ],
                        "uploader": "Warga Cicendo",
                        "uploader_id": "881001",
                        "channel": "warga.cicendo",
                        "media_type": "image",
                        "like_count": 2,
                        "comment_count": 1,
                        "title": "Jalan berlubang Jalan Pajajaran",
                        "duration": None,
                    },
                    "metadata": None,
                    "followed_tags": ["#Bandung", "#JalanRusak", "#Cicendo"],
                    "looked_up": True,
                },
                "validations": {
                    "first": {
                        "matched": True,
                        "reason": "Passed 2A First Validate criteria",
                        "evaluated_caption": True,
                        "evaluated_thumbnail": True,
                        "scores": {
                            "thumbnail_matches_caption": 0.93,
                            "thumbnail_actionable": 0.91,
                            "caption_actionable": 0.95,
                            "caption_has_context_and_location": 0.88,
                            "complaint_category": "public_infrastructure",
                            "complaint_category_confidence": 0.96,
                            "complaint_category_probabilities": {
                                "public_infrastructure": 0.96,
                                "public_service": 0.03,
                                "legal_apparatus": 0.01,
                                "not_actionable": 0.0,
                            },
                        },
                    },
                    "second": {
                        "date": "2026-12-14",
                        "location": {
                            "provinsi": "Jawa Barat",
                            "regency": "Bandung",
                            "type": "KOTA",
                            "kecamatan": "Cicendo",
                            "jalan": "Jalan Pajajaran",
                        },
                        "authorities": [
                            {
                                "name": "Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung",
                                "score": "high",
                                "confidence": "high",
                                "response": "Terima kasih atas laporannya, segera kami koordinasikan dengan tim terkait.",
                                "source": [],
                            },
                            {
                                "name": "Dinas Perhubungan Kota Bandung",
                                "score": "medium",
                                "confidence": "medium",
                                "response": None,
                                "source": [],
                            },
                        ],
                        "context": "Lubang jalan berdiameter besar dan dalam dilaporkan di Jalan Pajajaran, Kecamatan Cicendo, Kota Bandung, Jawa Barat pada 14 Desember 2026. Berdasarkan laporan warga dan verifikasi komentar lokasi, sedikitnya dua pengendara sepeda motor telah terjatuh di titik tersebut dalam 24 jam terakhir sehingga menimbulkan risiko keselamatan tinggi.",
                        "category": ["Kerusakan Infrastruktur", "Kecelakaan"],
                        "confidence": "high",
                        "sources": ["prfmnews.pikiran-rakyat.com"],
                        "is_recent_incident": True,
                        "is_genuine_complaint": True,
                        "sensitivity_tier": "public_service",
                        "post_url": "https://www.instagram.com/p/DemoNormative01/",
                        "source": "instagram:tags",
                        "priority_score": 0.842,
                        "priority_breakdown": {
                            "urgency_impact": 0.88,
                            "evidence_completeness": 0.77,
                            "priority_score": 0.842,
                        },
                        "publishing_decision": "auto_publish",
                        "decision_reason": "Auto-published: public_service tier with high confidence (priority_score=0.84)",
                    },
                },
                "osint": {
                    "model": "gemini-4-hydrogen",
                    "agent": "osint-extractor",
                    "decision_model": "jev-1.14",
                    "executed_at": "2026-12-14T07:30:12+00:00",
                    "duration_seconds": 28.4,
                    "images_inspected": 1,
                    "comments_inspected": 1,
                },
            },
        },
        {
            "report_id": "rep_overdue_01",
            "frame_media_urls": [img_over],
            "demo_sla_preset": "overdue",
            "payload": {
                "post": {
                    "source": "instagram:tags",
                    "url": "https://www.instagram.com/p/DemoOverdue01/",
                    "taken_at": "2026-12-12T10:15:00+00:00",
                    "caption": "Gorong-gorong ambles di Jalan Soekarno-Hatta Gedebage makin parah, air meluap ke jalur lambat dan bikin macet panjang tiap hujan.",
                    "thumbnail_bob": "eg-dump/thumbnails/demo/overdue_01.jpg",
                    "data": {
                        "thumbnail_frames": [
                            {
                                "frame_bob": "eg-dump/thumbnails/demo/overdue_01.jpg",
                                "context": "DRAINASE AMBLES SOEKARNO HATTA GEDEBAGE BANDUNG",
                            }
                        ],
                        "comments": [],
                        "uploader": "Info Bandung Timur",
                        "uploader_id": "881002",
                        "channel": "infobandungtimur",
                        "media_type": "image",
                        "like_count": 14,
                        "comment_count": 3,
                        "title": "Drainase ambles Gedebage",
                        "duration": None,
                    },
                    "metadata": None,
                    "followed_tags": ["#Gedebage", "#BanjirBandung"],
                    "looked_up": True,
                },
                "validations": {
                    "first": {
                        "matched": True,
                        "reason": "Passed 2A First Validate criteria",
                        "evaluated_caption": True,
                        "evaluated_thumbnail": True,
                        "scores": {
                            "thumbnail_matches_caption": 0.91,
                            "thumbnail_actionable": 0.93,
                            "caption_actionable": 0.94,
                            "caption_has_context_and_location": 0.92,
                            "complaint_category": "public_infrastructure",
                            "complaint_category_confidence": 0.98,
                            "complaint_category_probabilities": {
                                "public_infrastructure": 0.98,
                                "public_service": 0.02,
                                "legal_apparatus": 0.0,
                                "not_actionable": 0.0,
                            },
                        },
                    },
                    "second": {
                        "date": "2026-12-12",
                        "location": {
                            "provinsi": "Jawa Barat",
                            "regency": "Bandung",
                            "type": "KOTA",
                            "kecamatan": "Gedebage",
                            "jalan": "Jalan Soekarno-Hatta",
                        },
                        "authorities": [
                            {
                                "name": "Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung",
                                "score": "high",
                                "confidence": "high",
                                "response": None,
                                "source": [],
                            },
                            {
                                "name": "BPBD Kota Bandung",
                                "score": "medium",
                                "confidence": "high",
                                "response": None,
                                "source": [],
                            },
                        ],
                        "context": "Struktur saluran drainase di tepi Jalan Soekarno-Hatta, Kecamatan Gedebage, Kota Bandung mengalami ambles sehingga air hujan meluap ke jalur lambat. Kondisi ini menghambat arus lalu lintas dan membahayakan pengendara roda dua karena bibir beton saluran yang retak.",
                        "category": ["Kerusakan Infrastruktur", "Banjir"],
                        "confidence": "high",
                        "sources": ["detik.com"],
                        "is_recent_incident": True,
                        "is_genuine_complaint": True,
                        "sensitivity_tier": "public_service",
                        "post_url": "https://www.instagram.com/p/DemoOverdue01/",
                        "source": "instagram:tags",
                        "priority_score": 0.876,
                        "priority_breakdown": {
                            "urgency_impact": 0.9,
                            "evidence_completeness": 0.83,
                            "priority_score": 0.876,
                        },
                        "publishing_decision": "auto_publish",
                        "decision_reason": "Auto-published: public_service tier with high confidence (priority_score=0.88)",
                    },
                },
                "osint": {
                    "model": "gemini-4-hydrogen",
                    "agent": "osint-extractor",
                    "decision_model": "jev-1.14",
                    "executed_at": "2026-12-12T10:42:05+00:00",
                    "duration_seconds": 31.2,
                    "images_inspected": 1,
                    "comments_inspected": 0,
                },
            },
        },
        {
            "report_id": "rep_resolved_01",
            "frame_media_urls": [img_res],
            "demo_sla_preset": "resolved",
            "payload": {
                "post": {
                    "source": "instagram:tags",
                    "url": "https://www.instagram.com/p/DemoResolved01/",
                    "taken_at": "2026-12-11T13:10:00+00:00",
                    "caption": "Lampu PJU mati total sepanjang 300 meter di Jalan Surya Sumantri Sukajadi dan ada dahan pohon miring hampir kena kabel.",
                    "thumbnail_bob": "eg-dump/thumbnails/demo/resolved_01.jpg",
                    "data": {
                        "thumbnail_frames": [
                            {
                                "frame_bob": "eg-dump/thumbnails/demo/resolved_01.jpg",
                                "context": "PJU PADAM JL SURYA SUMANTRI SUKAJADI",
                            }
                        ],
                        "comments": [],
                        "uploader": "Warga Sukajadi",
                        "uploader_id": "881003",
                        "channel": "warga.sukajadi",
                        "media_type": "image",
                        "like_count": 7,
                        "comment_count": 2,
                        "title": "PJU padam Surya Sumantri",
                        "duration": None,
                    },
                    "metadata": None,
                    "followed_tags": ["#Sukajadi", "#PJU"],
                    "looked_up": True,
                },
                "validations": {
                    "first": {
                        "matched": True,
                        "reason": "Passed 2A First Validate criteria",
                        "evaluated_caption": True,
                        "evaluated_thumbnail": True,
                        "scores": {
                            "thumbnail_matches_caption": 0.9,
                            "thumbnail_actionable": 0.87,
                            "caption_actionable": 0.91,
                            "caption_has_context_and_location": 0.9,
                            "complaint_category": "public_infrastructure",
                            "complaint_category_confidence": 0.94,
                            "complaint_category_probabilities": {
                                "public_infrastructure": 0.94,
                                "public_service": 0.05,
                                "legal_apparatus": 0.01,
                                "not_actionable": 0.0,
                            },
                        },
                    },
                    "second": {
                        "date": "2026-12-11",
                        "location": {
                            "provinsi": "Jawa Barat",
                            "regency": "Bandung",
                            "type": "KOTA",
                            "kecamatan": "Sukajadi",
                            "jalan": "Jalan Surya Sumantri",
                        },
                        "authorities": [
                            {
                                "name": "Dinas Perhubungan Kota Bandung",
                                "score": "high",
                                "confidence": "high",
                                "response": "Tim Unit PJU Wilayah Barat (PIC: Regu Pemeliharaan 02) telah mengganti 4 titik ballast PJU dan memangkas dahan pohon pada 12 Desember 2026 pukul 14.30 WIB. Lampu kembali menyala normal.",
                                "source": [],
                            }
                        ],
                        "context": "Penerangan Jalan Umum (PJU) dilaporkan padam sepanjang kurang lebih 300 meter di Jalan Surya Sumantri, Kecamatan Sukajadi, Kota Bandung, disertai dahan pohon yang condong ke arah jaringan kabel udara.",
                        "category": ["Kerusakan Infrastruktur", "Lingkungan"],
                        "confidence": "high",
                        "sources": ["bandung.go.id"],
                        "is_recent_incident": True,
                        "is_genuine_complaint": True,
                        "sensitivity_tier": "public_service",
                        "post_url": "https://www.instagram.com/p/DemoResolved01/",
                        "source": "instagram:tags",
                        "priority_score": 0.715,
                        "priority_breakdown": {
                            "urgency_impact": 0.68,
                            "evidence_completeness": 0.78,
                            "priority_score": 0.715,
                        },
                        "publishing_decision": "auto_publish",
                        "decision_reason": "Auto-published: public_service tier with high confidence (priority_score=0.72)",
                    },
                },
                "osint": {
                    "model": "gemini-4-hydrogen",
                    "agent": "osint-extractor",
                    "decision_model": "jev-1.14",
                    "executed_at": "2026-12-11T13:35:00+00:00",
                    "duration_seconds": 24.8,
                    "images_inspected": 1,
                    "comments_inspected": 0,
                },
            },
        },
        {
            "report_id": "rep_sensitive_01",
            "frame_media_urls": [img_due],
            "demo_sla_preset": "due_process_published",
            "payload": {
                "post": {
                    "source": "x:search",
                    "url": "https://x.com/demo/status/20261213001",
                    "taken_at": "2026-12-13T09:00:00+00:00",
                    "caption": "Viral dugaan pungli retribusi parkir tanpa karcis resmi di kawasan Dago Jalan Ir H Juanda dekat taman.",
                    "thumbnail_bob": "eg-dump/thumbnails/demo/sensitive_01.jpg",
                    "data": {
                        "thumbnail_frames": [
                            {
                                "frame_bob": "eg-dump/thumbnails/demo/sensitive_01.jpg",
                                "context": "TARIF PARKIR TIDAK SESUAI PERDA JL IR H JUANDA COBLONG",
                            }
                        ],
                        "comments": [],
                        "uploader": "Redacted Citizen",
                        "uploader_id": "881004",
                        "channel": "redacted_handle",
                        "media_type": "image",
                        "like_count": 4820,
                        "comment_count": 312,
                        "title": "Dugaan pungli parkir Coblong",
                        "duration": None,
                    },
                    "metadata": None,
                    "followed_tags": ["#Bandung", "#Pungli"],
                    "looked_up": True,
                },
                "validations": {
                    "first": {
                        "matched": True,
                        "reason": "Passed 2A First Validate criteria",
                        "evaluated_caption": True,
                        "evaluated_thumbnail": True,
                        "scores": {
                            "thumbnail_matches_caption": 0.89,
                            "thumbnail_actionable": 0.84,
                            "caption_actionable": 0.92,
                            "caption_has_context_and_location": 0.89,
                            "complaint_category": "legal_apparatus",
                            "complaint_category_confidence": 0.93,
                            "complaint_category_probabilities": {
                                "legal_apparatus": 0.93,
                                "public_service": 0.06,
                                "public_infrastructure": 0.01,
                                "not_actionable": 0.0,
                            },
                        },
                    },
                    "second": {
                        "date": "2026-12-13",
                        "location": {
                            "provinsi": "Jawa Barat",
                            "regency": "Bandung",
                            "type": "KOTA",
                            "kecamatan": "Coblong",
                            "jalan": "Jalan Ir. H. Juanda",
                        },
                        "authorities": [
                            {
                                "name": "Polrestabes Bandung",
                                "score": "high",
                                "confidence": "high",
                                "response": "Laporan telah diregistrasi untuk pemeriksaan prosedural awal oleh Satreskrim / Tim Saber Pungli.",
                                "source": [],
                            },
                            {
                                "name": "Inspektorat Daerah Kota Bandung",
                                "score": "medium",
                                "confidence": "medium",
                                "response": None,
                                "source": [],
                            },
                        ],
                        "context": "Dilaporkan dugaan pungutan retribusi parkir melebihi tarif resmi tanpa karcis di koridor Jalan Ir. H. Juanda, Kecamatan Coblong, Kota Bandung pada 13 Desember 2026. Identitas pelapor [NAMA TEREDAKSI] serta nomor kendaraan [PLAT TEREDAKSI] telah disamarkan sesuai standar redaksi PII dan asas praduga tak bersalah.",
                        "category": ["Kriminalitas", "Sosial"],
                        "confidence": "high",
                        "sources": ["kompas.com"],
                        "is_recent_incident": True,
                        "is_genuine_complaint": True,
                        "sensitivity_tier": "sensitive_legal",
                        "post_url": "https://x.com/demo/status/20261213001",
                        "source": "x:search",
                        "priority_score": 0.812,
                        "priority_breakdown": {
                            "urgency_impact": 0.84,
                            "evidence_completeness": 0.76,
                            "priority_score": 0.812,
                        },
                        "publishing_decision": "auto_publish",
                        "decision_reason": "Approved by Independent Verifier after PII redaction & due-process compliance check",
                    },
                },
                "osint": {
                    "model": "gemini-4-hydrogen",
                    "agent": "osint-extractor",
                    "decision_model": "jev-1.14",
                    "executed_at": "2026-12-13T09:28:40+00:00",
                    "duration_seconds": 39.1,
                    "images_inspected": 1,
                    "comments_inspected": 0,
                },
            },
        },
        {
            "report_id": "rep_sensitive_queue_02",
            "frame_media_urls": [img_ver],
            "demo_sla_preset": "verifier_queue",
            "payload": {
                "post": {
                    "source": "instagram:tags",
                    "url": "https://www.instagram.com/p/DemoSensitiveQueue02/",
                    "taken_at": "2026-12-15T04:15:00+00:00",
                    "caption": "Warga mengeluhkan dugaan permintaan biaya tambahan tidak resmi saat pengurusan surat keterangan di sekitar Jalan Moch. Toha Regol.",
                    "thumbnail_bob": "eg-dump/thumbnails/demo/sensitive_02.jpg",
                    "data": {
                        "thumbnail_frames": [
                            {
                                "frame_bob": "eg-dump/thumbnails/demo/sensitive_02.jpg",
                                "context": "LOKET PELAYANAN REGOL JL MOCH TOHA",
                            }
                        ],
                        "comments": [
                            {
                                "post_id": "demo_sens_2",
                                "text": "Saya juga diminta biaya tambahan minggu lalu oleh petugas loket [NAMA TEREDAKSI].",
                                "author": "akun_warga_99",
                                "author_id": "77123",
                                "timestamp": "2026-12-15T05:00:00+00:00",
                                "like_count": 42,
                            }
                        ],
                        "uploader": "Suara Warga Jabar",
                        "uploader_id": "881005",
                        "channel": "suarawarga.jabar",
                        "media_type": "image",
                        "like_count": 1240,
                        "comment_count": 88,
                        "title": "Dugaan biaya tidak resmi pelayanan",
                        "duration": None,
                    },
                    "metadata": None,
                    "followed_tags": ["#Regol", "#PelayananPublik"],
                    "looked_up": True,
                },
                "validations": {
                    "first": {
                        "matched": True,
                        "reason": "Passed 2A First Validate criteria",
                        "evaluated_caption": True,
                        "evaluated_thumbnail": True,
                        "scores": {
                            "thumbnail_matches_caption": 0.81,
                            "thumbnail_actionable": 0.79,
                            "caption_actionable": 0.89,
                            "caption_has_context_and_location": 0.85,
                            "complaint_category": "legal_apparatus",
                            "complaint_category_confidence": 0.88,
                            "complaint_category_probabilities": {
                                "legal_apparatus": 0.88,
                                "public_service": 0.11,
                                "public_infrastructure": 0.01,
                                "not_actionable": 0.0,
                            },
                        },
                    },
                    "second": {
                        "date": "2026-12-15",
                        "location": {
                            "provinsi": "Jawa Barat",
                            "regency": "Bandung",
                            "type": "KOTA",
                            "kecamatan": "Regol",
                            "jalan": "Jalan Moch. Toha",
                        },
                        "authorities": [
                            {
                                "name": "Inspektorat Daerah Kota Bandung",
                                "score": "high",
                                "confidence": "medium",
                                "response": None,
                                "source": [],
                            },
                            {
                                "name": "Polrestabes Bandung",
                                "score": "medium",
                                "confidence": "medium",
                                "response": None,
                                "source": [],
                            },
                        ],
                        "context": "Terdapat laporan warga mengenai dugaan permintaan biaya tambahan di luar ketentuan resmi pada layanan administrasi di sekitar Jalan Moch. Toha, Kecamatan Regol, Kota Bandung. Nama petugas [NAMA TEREDAKSI] dan kontak pelapor [NO. TELP TEREDAKSI] telah disamarkan menunggu peninjauan Verifikator Independen.",
                        "category": ["Sosial", "Kriminalitas"],
                        "confidence": "medium",
                        "sources": [],
                        "is_recent_incident": True,
                        "is_genuine_complaint": True,
                        "sensitivity_tier": "sensitive_legal",
                        "post_url": "https://www.instagram.com/p/DemoSensitiveQueue02/",
                        "source": "instagram:tags",
                        "priority_score": 0.778,
                        "priority_breakdown": {
                            "urgency_impact": 0.82,
                            "evidence_completeness": 0.7,
                            "priority_score": 0.778,
                        },
                        "publishing_decision": "human_verifier",
                        "decision_reason": "Routed to independent human verifier: sensitive/legal tier requires review",
                    },
                },
                "osint": {
                    "model": "gemini-4-hydrogen",
                    "agent": "osint-extractor",
                    "decision_model": "jev-1.14",
                    "executed_at": "2026-12-15T05:18:10+00:00",
                    "duration_seconds": 33.7,
                    "images_inspected": 1,
                    "comments_inspected": 1,
                },
            },
        },
    ]


def main() -> None:
    DEMO_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    OUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)

    records: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    # 1. Canonical walkthrough item from core_input.json -> rep_01jfk9x2
    if CORE_INPUT_PATH.exists():
        core_payload = json.loads(CORE_INPUT_PATH.read_text(encoding="utf-8"))
        _ensure_regency_fields(core_payload)
        url = core_payload["post"]["url"]
        seen_urls.add(url)
        records.append(
            {
                "report_id": "rep_01jfk9x2",
                "frame_media_urls": _copy_frames_for_url(url, "rep_01jfk9x2"),
                "demo_sla_preset": "on_track",
                "payload": core_payload,
            }
        )

    # 2. Extract curated real second_validate payloads from validation.sqlite3
    if SQLITE_PATH.exists():
        conn = sqlite3.connect(SQLITE_PATH)
        cur = conn.cursor()
        cur.execute(
            "SELECT url, status, payload_json FROM validated_posts "
            "WHERE stage='second_validate' ORDER BY updated_at DESC"
        )
        buckets: dict[tuple[str, str], int] = {}
        for url, status, pj in cur.fetchall():
            if not pj or url in seen_urls:
                continue
            try:
                payload = json.loads(pj)
            except Exception:
                continue
            sec = payload.get("validations", {}).get("second", {})
            prov = (sec.get("location", {}) or {}).get("provinsi") or ""
            # Keep target provinces (plus allow needs_more_evidence / reject with empty prov up to limit)
            if prov and prov not in TARGET_PROVINCES:
                continue
            key = (prov or "unknown", status)
            cap = 8 if prov == "Jawa Barat" and status == "auto_publish" else (
                4 if prov == "Jawa Barat" else 3
            )
            if buckets.get(key, 0) >= cap:
                continue
            if len(records) >= 24:
                break
            buckets[key] = buckets.get(key, 0) + 1
            seen_urls.add(url)
            _ensure_regency_fields(payload)
            rid = _slug_id(url, len(records))
            records.append(
                {
                    "report_id": rid,
                    "frame_media_urls": _copy_frames_for_url(url, rid),
                    "demo_sla_preset": "auto",
                    "payload": payload,
                }
            )
        conn.close()

    # 3. Append synthetic 3-Act Demo & Governance cases
    records.extend(_build_synthetic_cases())

    OUT_JSON_PATH.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} seed records to {OUT_JSON_PATH}")


if __name__ == "__main__":
    main()
