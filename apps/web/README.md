# `apps/web` — Unified Frontend Portal (React 19 + Meta Astryx)

Antarmuka web terpadu **Eval Grand** berbasis **React 19 + Vite + TypeScript + Meta Astryx (`@astryxdesign/core`)** yang menerapkan spesifikasi [docs/design.md](../../docs/design.md) (**NO SLOP Institutional Civic Ledger**) dan seluruh rute 4 zona pada [docs/sitemap.md](../../docs/sitemap.md).

## Zona Rute Terimplementasi

1. **Public Accountability View (`/`, `/r/:regency`, `/r/:regency/:kecamatan_name`, `/reports/:report_id`, `/reports/:report_id/evidence`, `/reports/:report_id/dispute`, `/needs-evidence*`, `/scorecard*`, `/audit-log`):**
   - Feed prioritas non-viral (`priority_score = 0.65 × urgency_impact + 0.35 × evidence_completeness`), PII-redacted `context`, Public SLA Clock, Public SLA Scorecard, Immutable Audit Log, dan aksi terstruktur (**Tambah Bukti** & **Sanggah Penyelesaian** tanpa kolom komentar bebas).
2. **Internal Pemda / OPD Workspace (`/opd`, `/opd/cases/:report_id`, `/opd/sla`):**
   - Kotak masuk tiket terurut risiko SLA, dossier lengkap dengan transkrip OCR frame, **Official Response Composer** dengan pratinjau **AI Reaction Quality Audit** (*Respon Normatif* vs *Substantif*), serta gerbang **Proof-of-Action** (`public_service`) dan **Due Process Procedural Status** (`sensitive_legal`).
3. **Independent Verifier Console (`/verifier`, `/verifier/review/:report_id`, `/verifier/contributions`, `/verifier/audit`):**
   - Antrean *Tiered Confidence Gate*, workbench OSINT 2-panel (bukti mentah + kontras viralitas vs editor redaksi PII), dan moderasi kontribusi/sanggahan warga dengan alasan audit wajib.
4. **Auth & Utility (`/login`, `/logout`, `/403`, `/404`):**
   - Penegakan RBAC lintas peran + pemilih peran demo cepat di header, toggle Mode Terang/Gelap, **Reset Data Demo**, serta utilitas **Ingest `CoreReportPayload` JSON** untuk menempel langsung output dari `services/ai/scripts/second_validate.py`.

## Menjalankan Secara Lokal

> Gunakan Node.js `v22+` (tersedia di `~/.nvm/versions/node/v22.23.1/bin`).

```bash
cd apps/web
npm install

# (Opsional) Ekstrak ulang dataset hibrida dari services/ai/data/validation.sqlite3 + core_input.json
npm run seed

# Jalankan dev server (http://localhost:5173)
npm run dev

# Verifikasi typecheck, unit test, dan build produksi
npm run typecheck
npm run test
npm run build
```
