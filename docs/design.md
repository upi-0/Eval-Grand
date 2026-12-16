# Eval Grand — Web Design System & NO SLOP Specification (`apps/web`)

> **Scope:** Authoritative visual identity, **NO SLOP** anti-pattern contract, **Meta Astryx (`@astryxdesign/core`)** token/theming architecture, zone layouts, and domain component specifications for the unified Eval Grand web portal (`apps/web`).
> **Sources of Truth:** [README.md](../README.md), [docs/sitemap.md](./sitemap.md), [docs/abstract.md](./abstract.md), [services/ai/schemas.py](../services/ai/schemas.py), and [assets/logo-eval-grand-01.png](../assets/logo-eval-grand-01.png).

---

## 1. Design Thesis & Product Soul

Eval Grand is **not** a generic SaaS dashboard, **not** a dark-mode AI hype landing page, and **not** a cluttered legacy government portal. Its design archetype is an **Institutional Civic Ledger** — combining the daylight clarity of public-interest civic design, the scannable density of an investigative data desk, and the operational discipline of an incident-triage workbench.

Every visual decision in `apps/web` must physically enforce Eval Grand's two core missions from [docs/abstract.md](./abstract.md) and [README.md](../README.md):

1. **Visual Anti-*"No Viral No Justice"*:** Social-media dopamine mechanics are structurally banned from public views. Visual hierarchy is driven exclusively by calibrated **`priority_score`** (`0.65 × urgency_impact + 0.35 × evidence_completeness`), verified geographic scope (`Provinsi › Kecamatan › Jalan`), and **Public SLA Clocks** — never likes, shares, or trending flames.
2. **Visual Anti-*"Trial by Social Media"*:** The interface projects calm, judicial restraint. Evidence is structured, PII redaction is explicit and dignified, free-form comment boxes do not exist, and `sensitive_legal` reports follow a sober **Due Process** presentation free of sensationalism.
3. **Design System Backbone — Meta Astryx:** `apps/web` is built on **Astryx** (`@astryxdesign/core` + `@astryxdesign/cli` + `@stylexjs/stylex`). We adopt Astryx's **theming-without-wrapping** philosophy: override semantic CSS custom properties via `defineTheme()`, compose with stock accessible Astryx primitives first, and eject (`swizzle`) only when domain behavior truly demands it.

---

## 2. The NO SLOP Philosophy & Hard Ban Contract

AI coding agents and rushed frontend builds routinely converge on recognizable visual clichés ("AI slop"). This section is a **non-negotiable rejection contract** for every screen and PR in `apps/web`.

### 2.1 Visual & Aesthetic Never-List
- **NO** dark-mode-first landing pages with purple/indigo radial spotlight glows or floating neon mesh gradients. Eval Grand is **Light-First** (daylight-readable for Indonesian citizens on mobile and government staff in bright offices), with a disciplined, WCAG-verified Dark Mode companion.
- **NO** raw unstyled `Inter` across the entire app, and **NO** decorative gradient fills (`background-clip: text`) on headings or numbers.
- **NO** glassmorphism (`backdrop-filter: blur`) layered over busy content or cards; surfaces rely on crisp tone shifts and `1px` hairline borders.
- **NO** generic 3D blobs, abstract floating AI sparkles, stock handshakes, or decorative illustrations that convey zero civic data.
- **NO** raw Unicode emojis (`🚨`, `🔥`, `✅`, `📊`, `🏛️`) as UI icons or status indicators. Use a single consistent stroke icon family (`1.75px` stroke).
- **NO** decorative charts (3D pies, unlabelled sparklines, fake upward trends) or invented marketing counters (*"99.9% Satisfaction"*). Every displayed metric must bind to a real `services/core` API field.

### 2.2 Layout & Composition Never-List
- **NO** cookie-cutter SaaS hero (*centered badge pill + gradient headline + 2 pill buttons + 3 symmetric icon-in-circle feature cards*).
- **NO** **"Card + Border + Border Radius" Box Slop** — do NOT wrap every section, sidebar widget, KPI tile, or list item in separate floating rounded white boxes (`border: 1px solid; border-radius: 10px`) on a gray canvas. Instead, use a **Flat Paper / Ledger Canvas** (`#FFFFFF` Light / `#0B1220` Dark) structured by continuous **`1px` horizontal and vertical hairlines** (`--color-border`) and **StackOverflow-style flush feeds** (`border-top` / `border-bottom`, `gap: 0`, *saling mepet*).
- **NO** Russian-doll nesting (card inside card inside card with stacked drop shadows) and **NO** boxed pill-spam for categories, OSINT citation domains, or sidebar authority lists.
- **NO** monotonous equal-weight grids where an `Overdue / Unanswered` flood hazard looks visually identical to a resolved minor complaint.
- **NO** orphaned action overload or mismatched capsule/pill buttons — enforce the **1-to-3 Action Budget** with aligned full-width rectangular (`2px`) CTAs in sidebars.

### 2.3 Civic & Governance Anti-Patterns (Product-Breaking Slop)
- **NEVER** display `like_count`, `comment_count`, heart/upvote icons, uploader handles, or user avatars on Public routes (`/`, `/p/*`, `/r/*`, `/needs-evidence*`, `/scorecard*`).
- **NEVER** render a free-form comment box, emoji reaction bar, or social share counter on `/r/:report_id`. Only the **Moderated Evidence-Only Bar** (**Tambah Bukti** and conditional **Sanggah Penyelesaian**) is permitted.
- **NEVER** style `sensitive_legal` cases with flashing red sirens, warning-tape banners, or accusatory copy. Use calm **Due Process** indigo-slate styling.
- **NEVER** allow OPD responders to click `Selesai` without satisfying the Proof-of-Action uploader (`public_service`) or Procedural Registration fields (`sensitive_legal`).
- **NEVER** rely on color alone to communicate SLA, audit, or priority states. Every status must pair **Color + Icon + Explicit Text Label**.

### 2.4 State Completeness Mandate
Every interactive control, table, feed, and form in `apps/web` must explicitly implement all **8 UI states**:
1. `default` — Clean resting state with clear affordance.
2. `hover` — Subtle surface/border shift (never jarring layout-shifting scale jumps).
3. `focus-visible` — High-contrast `2px` focus ring (`--color-focus-ring`, offset `2px`) for full keyboard navigation.
4. `active` — Crisp tactile press feedback.
5. `loading` — Dimension-matched structural skeletons (preventing Cumulative Layout Shift); never a bare centered spinner on a blank page.
6. `empty` — Honest civic empty state explaining *why* it is empty (e.g., *"Belum ada laporan terlambat di Kecamatan Cinambo"*) with a concrete next route.
7. `error` — Recoverable inline alert preserving form input with an explicit retry action.
8. `disabled` — Muted appearance paired with a visible reason hint when domain-gated (e.g., *"Tombol Sanggah Penyelesaian aktif setelah instansi menandai laporan Selesai"*).

---

## 3. Brand Identity & Logo System

Reference asset: [assets/logo-eval-grand-01.png](../assets/logo-eval-grand-01.png) (`2025×2134` master).

### 3.1 Visual Anatomy & Extracted Brand DNA
The Eval Grand mark encodes the product story directly into three exact pixel-sampled hues:

| Element in Logo | Exact Hex | RGB | Brand Meaning |
| :--- | :--- | :--- | :--- |
| **Outer Wings & Wordmark (`Eval Grand`)** | `#1E3872` | `rgb(30, 56, 114)` | **Deep Civic Navy** — Institutional authority, legal gravitas, public trust. |
| **Inner Wings & Long Underline Bar** | `#64C3C1` | `rgb(100, 195, 193)` | **Civic Teal** — Civic clarity, verified transparency, the citizen-to-state bridge. |
| **Center Spine, 4-Point Spark & Short Bar** | `#E8B931` | `rgb(232, 185, 49)` | **Signal Amber** — Independent verification spark, audit vigilance, catalytic spotlight. |
| **Subtle Butterfly Watermark** | `#F9F9F9` on `#FFFFFF` | `rgb(249, 249, 249)` | Restraint and editorial depth; never competes with foreground content. |

The **butterfly** represents the catalytic effect of lifting a single 2-like citizen report into structured institutional action; the **4-point gold star** represents the 4 architectural pillars (*Crawl, Validate, Report, Record*); the **dual horizontal bars** (longer Teal + shorter Amber) echo the **Standalone Dual-View Forum** audited by an independent operator.

### 3.2 Logo Usage Rules
- **Primary Horizontal Lockup** (butterfly + `Eval Grand` + dual bars): Use in the public top navigation bar (`height: 28px–34px`, minimum width `128px`), `/login` header (`height: 44px`), and public footer.
- **Mark-Only Emblem** (butterfly + 4-point spark without wordmark): Use for favicons, collapsed OPD/Verifier sidebar rails (`28px–32px`), and mobile compact headers (`< 400px`) when paired with a route title.
- **Clearspace:** Maintain unobstructed padding equal to at least `1.5×` the height of the gold 4-point spark on all four sides.
- **Dark Surface Treatment:** On dark surfaces (`#0B1220` / `#111A2C`), swap ONLY the navy wordmark and outer navy wings to `#EEF3FA` (or use an SVG variant where outer wings shift to `#3B62B8` / `#EEF3FA` and wordmark is `#EEF3FA`) while keeping `#64C3C1` inner wings and `#E8B931` center spark unchanged. Never place the dark `#1E3872` PNG directly onto a dark background inside an awkward white sticker box.
- **Watermark Discipline:** The cropped translucent butterfly silhouette seen on the right edge of `logo-eval-grand-01.png` may be used **at most once per page** at `3–4%` opacity as a quiet architectural anchor on `/` (landing header edge) or `/login`. **Never** place it behind tables, report dossiers, media galleries, or audit logs.
- **Dual-Bar Motif:** The logo's signature Teal (`#64C3C1`) + Amber (`#E8B931`) asymmetric dual-bar geometry can be reused sparingly as a `3px` section header accent rule or active brand divider — tying the UI seamlessly back to the logo without visual clutter.

---

## 4. Astryx Architecture & Semantic Token System

### 4.1 Astryx Integration Rules (`@astryxdesign/core`)
1. **Scaffold & Agent Grounding First:**
   ```bash
   npx @astryxdesign/cli init
   ```
   Always use the scoped `@astryxdesign/cli` package. Inspect real component APIs before writing UI code using `npx @astryxdesign/cli component <Name>` and `npx @astryxdesign/cli component --list`.
2. **Token-First Theming, Zero Wrapper Bloat:**
   Never create redundant wrapper components like `<EvalGrandButton>` or `<EvalGrandCard>` solely to change colors or radii. Override Astryx's CSS custom properties through `defineTheme()` (compiled statically with `astryx theme build` for optimal SSR/first-paint).
3. **StyleX & Swizzle Policy:**
   - Default mode: Consume `@astryxdesign/core` via its pre-compiled CSS imports (`reset.css`, `astryx.css`, and our compiled Eval Grand theme CSS) plus layout primitives (`Stack`, `HStack`, `VGrid`, `Toolbar`).
   - Custom component layout styles: Reference Astryx StyleX token maps (`colorVars`, `spacingVars` from `@astryxdesign/core/theme/tokens.stylex`) so every custom civic module automatically inherits light/dark mode and density.
   - Ejecting (`npx @astryxdesign/cli swizzle <Component>`): **Only** permitted when internal DOM/ARIA behavior cannot be composed from stock Astryx primitives. Because swizzled components contain raw `stylex.create()` calls, ensure the bundler's **StyleX compiler plugin** (Vite or Next.js) is active before swizzling.

### 4.2 WCAG-Verified Color Palette (Light-First + Dark Mode)

All neutrals carry a subtle `1–3%` cool navy tint aligned with `#1E3872` so surfaces never feel sterile or disconnected from the logo. Every text-on-surface pairing below has been mathematically verified against **WCAG 2.1 AA (≥ 4.5:1)** and **AAA (≥ 7.0:1)**.

> **CRITICAL NO-SLOP CONTRAST GUARDRAIL:** Raw logo Teal (`#64C3C1`, `2.08:1` on white) and raw logo Gold (`#E8B931`, `1.84:1` on white) are **STRICTLY FORBIDDEN as text or icon foregrounds on light surfaces**. On light backgrounds, they are reserved exclusively for decorative rules, progress bar fills, status dots, and chart strokes; light-mode text must use Accessible Teal Ink (`#0E6B69`, `6.31:1`) or Deep Ochre Ink (`#7A5100`, `6.46:1`).

#### Core Surface, Ink, Border & Brand Tokens

| Astryx Semantic Token | Light Mode (Default) | Dark Mode | Verified Contrast | UI Role |
| :--- | :--- | :--- | :--- | :--- |
| `--color-background-body` | `#FFFFFF` | `#0B1220` | — | Unified flat civic paper canvas (Light) vs deep night ledger (Dark) |
| `--color-background-surface` | `#FFFFFF` | `#0B1220` | — | Primary panels, headers, drawers, sticky rails |
| `--color-background-card` | `#FFFFFF` | `#0F1829` | — | Flat ledger containers, drawers, dialogs |
| `--color-background-muted` | `#F4F6FA` | `#131F35` | — | Subtle hover tints, OCR panes, audit headers, `[REDACTED]` chips |
| `--color-text-primary` | `#0F1A2E` | `#EEF3FA` | `17.39:1` / `15.59:1` (AAA) | Headlines, report `context`, primary table cells |
| `--color-text-secondary` | `#465672` | `#9FB0CA` | `7.41:1` / `7.90:1` (AAA) | Supporting metadata, authority sub-labels, filter labels |
| `--color-text-muted` *(ext)* | `#5B6B85` | `#8395B2` | `5.40:1` / `5.72:1` (AA) | Timestamps, IDs, captions, disabled helper hints |
| `--color-accent` | `#1E3872` | `#64C3C1` | `11.27:1` / `8.38:1` (AAA) | Primary CTAs, active nav tabs, focus anchor (Navy in Light, Logo Teal in Dark) |
| `--color-accent-muted` | `#E8EEF8` | `#163038` | — | Active tab fills, selected row tints, subtle highlight pills |
| `--color-on-accent` | `#FFFFFF` | `#0B1220` | `11.27:1` / `9.02:1` (AAA) | Foreground text/icons inside primary accent buttons |
| `--color-text-accent` | `#1E3872` | `#64C3C1` | `11.27:1` / `8.38:1` (AAA) | Inline links, breadcrumbs, authority links |
| `--color-border` | `#DCE3EE` | `#233352` | — | Default `1px` card outlines, table rows, section dividers |
| `--color-border-emphasized` | `#B8C5D9` | `#354B75` | — | Hover card outlines, active filter chips, sticky rail borders |
| `--color-border-control` | `#8C9DB8` | `#4B638F` | `≥ 3.0:1` UI | Inputs, selects, checkboxes, radio controls |
| `--color-focus-ring` *(ext)* | `#0E6B69` | `#64C3C1` | `≥ 6.3:1` | `2px` keyboard `:focus-visible` ring |

#### Brand Signal & Civic Accountability Status Tokens

| Domain State / Meaning | Token Group | Light (Ink / Bg / Border) | Dark (Ink / Bg / Border) | Verified Contrast | Where Used |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Verified / Civic Teal** | `--eg-teal-*` | `#0E6B69` / `#E8F7F6` / `#64C3C1` | `#64C3C1` / `#122D31` / `#2A6E70` | `6.88:1` / `8.38:1` | OSINT Verified stamp, Substantive reply badge, active pilot indicator |
| **On Track / `Selesai`** | `--color-success*` | `#146343` / `#EAF6F0` / `#A9DFC6` | `#5ED3A2` / `#10291F` / `#236B4F` | `6.54:1` / `8.33:1` | Resolved cases with Proof-of-Action, healthy SLA metrics |
| **`Respon Normatif` / `Needs Evidence` / Approaching SLA** | `--color-warning*` | `#7A5100` / `#FDF6DE` / `#E8B931` | `#F2C94C` / `#2A210B` / `#785F19` | `6.46:1` / `10.02:1` | AI Reaction Quality Audit warning, Needs Evidence queue, Verifier governance banner |
| **`Overdue / Unanswered` / High Risk (`≥ 0.75`) / `Reject`** | `--color-error*` | `#A61B29` / `#FDF0F1` / `#F0B4BA` | `#F6828C` / `#301419` / `#7F2C36` | `6.73:1` / `6.85:1` | Breached SLA clock, auto-escalation alert, critical urgency bar, destructive confirm |
| **`sensitive_legal` (Due Process) / In Verification** | `--color-info*` | `#2B3D7A` / `#EEF1FA` / `#BFC9E8` | `#9EB4F7` / `#18213D` / `#364B8A` | `9.07:1` / `7.80:1` | Due process procedural status, Verifier review queue tier badge |

#### `IncidentCategory` Controlled Encoding (Anti-Rainbow Rule)
`services/ai/schemas.py` defines 9 controlled Indonesian categories. **NEVER** assign 9 loud saturated pill backgrounds to a feed — it destroys visual hierarchy and drowns out SLA alerts. Instead, render all category pills on neutral `--color-background-muted` with `--color-text-primary` text and a single `6px` status dot mapped into 4 semantic clusters:

| Cluster | `IncidentCategory` Values | `6px` Dot Token |
| :--- | :--- | :--- |
| **Hazard & Disaster** | `Bencana Alam`, `Tanah Longsor`, `Banjir` | `#C42535` (Light) / `#F6828C` (Dark) |
| **Public Works & Mobility** | `Kerusakan Infrastruktur`, `Kecelakaan` | `#D49B1A` (Light) / `#F2C94C` (Dark) |
| **Legal & Social Order** | `Kriminalitas`, `Sosial` | `#2B3D7A` (Light) / `#9EB4F7` (Dark) |
| **Environment & General** | `Lingkungan`, `Lainnya` | `#0E6B69` (Light) / `#64C3C1` (Dark) |

### 4.3 Production Astryx Theme Definition (`apps/web/src/theme/eval-grand.theme.ts`)

```ts
import { defineTheme } from '@astryxdesign/core/theme';

export const evalGrandTheme = defineTheme({
  name: 'eval-grand',
  typography: {
    fonts: {
      heading: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
      body: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif",
      code: "'IBM Plex Mono', ui-monospace, SFMono-Regular, monospace",
    },
    scale: {
      base: 14,
      ratio: 1.2,
    },
  },
  motion: {
    character: 'crisp',
    tempo: 0.85,
  },
  tokens: {
    // Brand & Accent
    '--color-accent': ['#1E3872', '#64C3C1'],
    '--color-accent-muted': ['#E8EEF8', '#163038'],
    '--color-on-accent': ['#FFFFFF', '#0B1220'],
    '--color-text-accent': ['#1E3872', '#64C3C1'],

    // Surfaces (Flat Ledger Canvas)
    '--color-background-body': ['#FFFFFF', '#0B1220'],
    '--color-background-surface': ['#FFFFFF', '#0B1220'],
    '--color-background-card': ['#FFFFFF', '#0F1829'],
    '--color-background-muted': ['#F4F6FA', '#131F35'],

    // Text
    '--color-text-primary': ['#0F1A2E', '#EEF3FA'],
    '--color-text-secondary': ['#465672', '#9FB0CA'],

    // Borders
    '--color-border': ['#DFE5EF', '#233352'],
    '--color-border-emphasized': ['#B8C5D9', '#354B75'],
    '--color-border-control': ['#8C9DB8', '#4B638F'],

    // Semantic Status
    '--color-success': ['#146343', '#5ED3A2'],
    '--color-text-success': ['#146343', '#5ED3A2'],
    '--color-warning': ['#E8B931', '#F2C94C'],
    '--color-text-warning': ['#7A5100', '#F2C94C'],
    '--color-error': ['#C42535', '#F6828C'],
    '--color-text-error': ['#A61B29', '#F6828C'],
    '--color-info': ['#2B3D7A', '#9EB4F7'],
    '--color-text-info': ['#2B3D7A', '#9EB4F7'],

    // Architectural Crisp Radii (0px–2px; zero bubble-card slop)
    '--radius-none': '0px',
    '--radius-inner': '2px',
    '--radius-element': '2px',
    '--radius-container': '2px',
    '--radius-page': '4px',
    '--radius-full': '9999px',

    // Restraint Elevation
    '--shadow-low': [
      '0 1px 2px rgba(15, 26, 46, 0.05)',
      '0 1px 2px rgba(0, 0, 0, 0.35)',
    ],
    '--shadow-med': [
      '0 6px 16px -4px rgba(15, 26, 46, 0.09), 0 2px 6px -2px rgba(15, 26, 46, 0.05)',
      '0 8px 20px -4px rgba(0, 0, 0, 0.50)',
    ],
    '--shadow-high': [
      '0 18px 40px -8px rgba(15, 26, 46, 0.16), 0 4px 12px -4px rgba(15, 26, 46, 0.08)',
      '0 20px 44px -8px rgba(0, 0, 0, 0.65)',
    ],
  },
});
```

**Global CSS Entry Order & Theme Specificity Rule** (always pass `mode={state.appearance}` to Astryx `<Theme>` and override `[data-astryx-theme]` in `eval-grand.css` so stock `@astryxdesign/theme-neutral` black accents and `10px–12px` radii never bleed into Eval Grand primitives):
```css
@import '@astryxdesign/core/reset.css';
@import '@astryxdesign/core/astryx.css';
@import './theme/eval-grand.generated.css';
@import './theme/eval-grand-extensions.css'; /* --eg-teal-*, --color-focus-ring, zone ribbons */
```

---

## 5. Typography, Spacing, Geometry & Motion

### 5.1 Three-Role Typographic Architecture
Never apply raw pixel font sizes or arbitrary weights in component files. Use Astryx `<Heading>` and `<Text>` components bound to these three deliberate families:

| Role | Font Family | Weights Loaded | Rationale & Strict Usage |
| :--- | :--- | :--- | :--- |
| **`heading`** | **Plus Jakarta Sans** | `600`, `700`, `800` | Designed by Indonesian foundry Tokotype; echoes the geometric-humanist confidence of the `Eval Grand` wordmark. Tight tracking (`-0.02em`) on `display` / `H1–H2`. Used for page titles, province headers, KPI totals, and case titles. |
| **`body`** | **IBM Plex Sans** | `400`, `500`, `600` | Engineered for institutional legibility and dense data tables. Open counters keep long Indonesian OPD names (*"Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung"*) scannable on 360px phones. |
| **`code`** | **IBM Plex Mono** | `400`, `500`, `600` | Paired natively with IBM Plex Sans. Used strictly for `priority_score` (`0.7305`), SLA countdowns (`-04j 18m`), report IDs (`rep_01jfk9x2`), registration numbers (`No. Reg X`), ISO timestamps, OCR transcripts, and `[REDACTED]` tokens. |

**Typographic Discipline Rules:**
- **Tabular Numerals Mandatory:** Apply `font-variant-numeric: tabular-nums` to every table column, KPI stat, `priority_score`, SLA clock, and audit timestamp so live updates never cause horizontal jitter.
- **Readable Measure (`65–72ch`):** Report summaries (`validations.second.context`), official OPD replies, and legal notices must NEVER exceed `72ch` width, even on ultrawide monitors.
- **Type Scale Hierarchy** (Astryx `14px` base × `1.2` ratio):
  - **Display (Landing `/` only):** `34px–40px` (`800`, leading `1.12`, tracking `-0.025em`)
  - **Page Title (`H1`):** `24px–28px` (`700`, leading `1.2`, tracking `-0.02em`)
  - **Section Heading (`H2`):** `18px–20px` (`700`, leading `1.3`)
  - **Card / Case Title (`H3`):** `16px` (`600`, leading `1.38`)
  - **Body Prose (`context`):** `15px` (`400`, leading `1.62`) on `/r/:report_id`; `14px` (`400`, leading `1.5`) in tables/lists
  - **UI Metadata / Badges:** `12px–13px` (`500`, leading `1.35`) — **never smaller than `12px`** for any readable Indonesian civic text.

### 5.2 Spacing, Density & Concentric Geometry
- **4px Base Grid (`rem`-based):** Exclusively use Astryx spacing steps (`--spacing-0` through `--spacing-12`, i.e., `0` to `48px`) and layout props (`<Stack gap={4}>`, `<HStack gap={3}>`).
- **Role-Calibrated Density:**
  - Public Accountability View (`/` , `/p/*`, `/r/*`, `/needs-evidence`): `density="balanced"` (`16px–20px` card padding, `16px` vertical feed gaps, generous whitespace).
  - Public Scorecard & Audit Log (`/scorecard`, `/audit-log`): `density="balanced"` table rows (`48px` row height) for comfortable citizen scanning.
  - Internal OPD Workspace (`/opd/*`) & Verifier Console (`/verifier/*`): `density="compact"` (`38px–42px` table rows, `12px–16px` pane padding) optimized for high-volume operational triage.
- **Architectural Crisp Geometry (`0px–2px`):** Sharp institutional geometry (`0px` flush ledger rules, `2px` controls/media frames, `4px` modals/drawers only), never `10px–24px` bubble cards or capsule pills.
- **Flat-First Hairline Hierarchy:** Use a unified flat canvas (`#FFFFFF` Light / `#0B1220` Dark) divided by continuous `1px solid var(--color-border)` horizontal and vertical hairlines — never floating white boxes on a gray background. For urgent/overdue list rows, use `box-shadow: inset 3px 0 0 <status-color>` so top/bottom `1px` rules remain flush edge-to-edge.
- **Shadow Restraint:** `--shadow-low` for subtle interactive hover lift on clickable cards; `--shadow-med` for dropdown menus/popovers; `--shadow-high` exclusively for `Dialog` and `Drawer` overlays.
- **Motion (`character: 'crisp'`, `tempo: 0.85`):**
  - Micro-interactions (hover, chip toggle, tab indicator): `120ms–160ms` ease-out.
  - Overlays (`Drawer`, `Dialog`, collapsible OCR panes): `180ms–220ms`.
  - **Banned motion:** Parallax scrolling, scroll-jacking, springy bounce physics, looping shimmer/pulse animations on static badges, or auto-playing carousels.
  - Honor `@media (prefers-reduced-motion: reduce)` globally — replace slides with instant opacity fades.

---

## 6. Role-Zone Framing & Route Layout Blueprints

A multi-role platform fails when an OPD officer or Independent Verifier cannot tell at a glance which authority context they are acting in. `apps/web` shares **one unified Astryx design system** while applying distinct **Environmental Signifiers** across the four route zones in [docs/sitemap.md](./sitemap.md):

| Zone | Routes | Shell Layout | Top Environmental Ribbon (`3px`) | Navigation Anchors | Default Density |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Public Accountability** | `/`, `/p/*`, `/r/*`, `/needs-evidence*`, `/scorecard*`, `/audit-log` | Top header (`64px`, sticky) + centered `1200px` max-width container | Asymmetric brand dual-bar (`#1E3872` + `#64C3C1`) | `Wilayah Pilot`, `Butuh Bukti`, `Scorecard SLA`, `Audit Log`, subtle `Masuk Instansi` link | `balanced` |
| **2. Internal Pemda / OPD** | `/opd`, `/opd/cases/:id`, `/opd/sla` | Collapsible left sidebar (`240px`, `#1E3872` active markers) + top authority header (`56px`) | Solid Civic Teal (`#64C3C1`) + badge `OPD RESPONDER` | `Kotak Masuk`, `Monitor SLA`, Authority Scope pill, `Lihat Versi Publik` link | `compact` |
| **3. Independent Verifier** | `/verifier`, `/verifier/review/:id`, `/verifier/contributions`, `/verifier/audit` | High-focus top command bar (`56px`, deep navy `#141D33`) + split inspection workbench | Solid Signal Amber (`#E8B931`) + badge `OPERATOR INDEPENDEN • AUDIT AKTIF` | `Antrean Gate`, `Kontribusi & Sanggahan`, `Log Tata Kelola` | `compact` |
| **4. Auth & Utility** | `/login`, `/403`, `/404` | Centered single-focus architectural frame (`max-width: 440px`) on `#F6F8FB` | Subtle dual-bar accent atop card | Back to `/` | `balanced` |

### 6.1 Public Landing Page (`/`) — Asymmetric Editorial Blueprint
Reject the generic centered SaaS template. Compose `/` as an immediately useful **Civic Oversight Desk**:
- **Above-the-Fold Split Grid (`12-col`: `7` Left / `5` Right on desktop; stacked on mobile):**
  - **Left Column (Mission + Immediate Entry):**
    - Eyebrow in `IBM Plex Mono` (`12px`, Accessible Teal `#0E6B69`): `PLATFORM AKUNTABILITAS PUBLIK INDEPENDEN`
    - Crisp `H1` (`Plus Jakarta Sans` `36px`, `#0F1A2E`): Clear institutional statement contrasting real urgency over virality.
    - Concise 2-sentence explanation of how Eval Grand bridges social complaints to audited OPD action without *trial by social media*.
    - **Primary Entry Module:** Interactive **Pilot Province Selector** (`Jawa Barat` and active pilots with live case counts) linking directly to `/p/:prov_name`, paired with a single search input (`?q=`).
    - Compact 3-link utility bar below: `Scorecard SLA (/scorecard)` · `Butuh Bukti (/needs-evidence)` · `Audit Log (/audit-log)`.
  - **Right Column (Proof-First Live Civic Pulse):**
    - A single crisp bordered ledger card (`#FFFFFF`) displaying the **Live SLA Health Strip** (3 real KPIs: Active Reports, Overdue SLA, Substantive Response Rate) directly above the **Top 3 Highest-Priority Active Reports** (sorted strictly by `priority_score`, highlighting the non-viral urgency score so visitors grasp the product thesis in 3 seconds).
- **Below the Fold:**
  - **Active Priority Feed** (top 10 reports across pilot regions, category filter bar, link to regional hubs).
  - **Compact 3-Pillar Safeguard Strip** (horizontal hairline-divided editorial columns — **not** floating icon cards — explaining: `01. Prioritas Berbasis Risiko`, `02. Redaksi PII & Gate Berjenjang`, `03. Audit Kualitas Balasan & SLA`).

### 6.2 Pilot Province Hub (`/p/:prov_name`) & Kecamatan Feed (`/p/:prov_name/:kecamatan_name`)
- **Persistent Context Header:** Breadcrumb (`Beranda › Jawa Barat › Cinambo`), province/kecamatan title, and 4-column **Compact KPI Strip** (Active Cases, `Overdue / Unanswered`, Median Response Time, Substantive Rate).
- **Province Sub-Nav Tabs** (Astryx `Tabs`): `Laporan Prioritas` · `Butuh Bukti` *(with count badge)* · `Scorecard SLA` · `Audit Log`.
- **Kecamatan Directory (on `/p/:prov_name`):** Clean multi-column scannable index (alphabetical or sorted by active priority count) with subtle overdue dot indicators — never a bloated map widget unless backed by verified coordinates.
- **Filter & Sort Toolbar (on `/p/:prov_name` & `/p/:prov_name/:kecamatan_name`):**
  - Road/corridor (`?jalan=`) filter chips (e.g., `Jalan Rumah Sakit`), `IncidentCategory` dropdown, SLA `status` filter, and `sort` segmented control (`Prioritas AI [default]` | `Tenggat SLA` | `Terbaru`).
- **Feed Stream (StackOverflow-Style Flush Ledger):** Flush vertical stack (`.eg-ledger-list`, `border-top: 1px solid var(--color-border)`, `gap: 0`, *saling mepet*) of `CivicReportCard` rows (`border-bottom: 1px solid var(--color-border)`, `0px` radius) with a compact left stats column (`priority_score`, SLA status, response count) and `inset 3px` left status bar for `Overdue` / high-priority items.

### 6.3 Canonical Report Thread (`/r/:report_id`) — Architectural Flat Dossier
Zero floating cards or rounded boxes. Compose `/r/:report_id` as a continuous **Masthead + `8/4` Hairline Split** (`max-width: 1200px`) on the flat page canvas:

- **Slim Top Masthead Bar (`border-bottom: 1px solid var(--color-border)`):**
  - Left: Breadcrumb (`Beranda › Banten › Jambe › rep_b5f1effe`).
  - Right: Compact inline `IBM Plex Mono` OSINT 2B provenance stamp (`Terverifikasi OSINT 2B · N frame · timestamp · Audit Log →`) — replacing any separate bottom card.
- **Primary Editorial Column (`8 cols`, continuous `1px` right vertical divider on desktop):**
  1. **Category Eyebrow & Date:** Inline `6px` semantic dot + uppercase category labels separated by `·` (zero pill boxes) + right-aligned monospace incident date (`YYYY-MM-DD`).
  2. **Headline (`H1`) & Hairline Metadata Strip:** Strong `26px–28px` `Plus Jakarta Sans` headline above a flush top/bottom `1px` bordered metadata strip (`Lokasi` | `Sumber Intake` | `Confidence` | optional `Due Process`).
  3. **Incident Summary (`validations.second.context`):** Set in `15.5px IBM Plex Sans`, line-height `1.68`, max measure `68ch`, rendering inline `2px` `PIIRedactedText` tokens cleanly.
  4. **Journalistic Media Grid (`EvidenceGallery`):** Max 3 inspected frames in an asymmetric 1-lead + 2-thumb grid with sharp `2px` corners (`gap: 6px`) and **no floating dark pills over images**; instead displays a unified provenance caption strip underneath (`Media Teredaksi PII · N frame bukti lapangan terverifikasi — Klik frame untuk memperbesar`). Click opens lightbox; raw OCR text stays hidden on Public view per [docs/sitemap.md](./sitemap.md#L194).
  5. **Inline OSINT Corroborating Sources (`validations.second.sources[]`):** Clean typographic inline links (`Sumber Koroborasi OSINT: kompas.com ↗ · detik.com ↗`, zero boxed chips).
  6. **Official Authority Response Timeline:** Separated by a `1px` horizontal top rule. Renders a true vertical timeline spine (`border-left: 1px solid var(--color-border-emphasized)`) with node markers, unboxed authority replies, sharp left-bordered **`ReactionAuditCallout`** blocks, and Proof-of-Action notes (or a flush **`DueProcessCard`** for `sensitive_legal`).
- **Sticky Accountability Ledger (`4 cols`, `position: sticky; top: 78px`, `padding-left: 28px`):**
  Four unboxed, left-aligned sections separated solely by `1px` horizontal rules (`border-bottom: 1px solid var(--color-border)`):
  1. **`PublicSLAClock`:** `11px` uppercase label + large `22px–24px` tabular monospace countdown/elapsed readout + crisp inline semantic status label (no wide yellow/red rounded box).
  2. **`PriorityScoreMeter`:** `26px` tabular monospace `priority_score` + `Non-Viral` stamp, sharp `4px` `0px`-radius dual-segment bar (`Urgensi & Dampak 65%` vs `Kelengkapan Bukti 35%`), and aligned 2-row breakdown.
  3. **Assigned Authorities List (`Instansi Tertuju`):** Flush hairline-divided rows (`gap: 0`, `border-bottom: 1px solid var(--color-border)`) with authority name link on left and uppercase monospace `UTAMA` / `PENDUKUNG` on right (zero rounded boxes).
  4. **`ModeratedEvidenceBar`:** Unboxed; equal `100%` full-width sharp (`2px`) Astryx `<Button>` controls (**Tambah Bukti** primary + **Sanggah Penyelesaian** secondary, disabled with tooltip until `Selesai`), followed by a concise governance footnote.

### 6.4 Citizen Structured Actions (`/r/:id/evidence`, `/r/:id/dispute`, `/needs-evidence/:id/contribute`)
- Rendered as a right-hand **Astryx `Drawer`** (`width: 520px`) on desktop or **`Bottom Sheet`** on mobile when navigated from a thread/queue, while remaining a full standalone centered page when visited directly via URL.
- **Top Governance Banner (`--color-info` tint):** Explicitly states that submitted photos/notes pass through **AI Validation & PII Redaction** before appearing publicly, and contributor identity is never published.
- **Structured Fields Only:** Evidence uploader (with client-side file/format preview), verified road/landmark field (`jalan`), observed date/time, and concise factual observation (character-guided, never a social comment box). For `dispute`, field photo proof is mandatory.

### 6.5 Public SLA Scorecard (`/scorecard`, `/p/:prov/scorecard`, `/scorecard/:slug`) & Audit Log (`/audit-log`)
- **Scorecard Table:** Full-width Astryx `Table` (`density="balanced"`) with sticky header, search input (`?q=`), province filter, and sortable numeric columns: `Instansi`, `Total Kasus`, `Respon Substantif (%)`, `Flag Respon Normatif`, `Overdue / Unanswered`, `Median Respon`, and `Tingkat Sanggahan`. Include a clean inline horizontal stacked bar (`100px` wide) per row showing `Substantif` (Green) vs `Normatif` (Amber) vs `Overdue` (Crimson).
- **Authority Profile (`/scorecard/:authority_slug`):** Authority header + 4 KPI tiles + category breakdown bar + filtered list of assigned public reports linking to `/r/:report_id`.
- **Immutable Audit Log (`/audit-log`, `/p/:prov/audit-log`):** Styled like a crisp public gazette / verifiable ledger. Each entry uses a 4-column structured row (`IBM Plex Mono` UTC/WIB timestamp | Role chip `SYSTEM GATE` / `VERIFIER` / `SLA WORKER` | Action badge | Report ID + full `decision_reason`), with an explicit top notice: *"Catatan bersifat append-only (tidak dapat diubah atau dihapus)."*

### 6.6 Internal Pemda / OPD Workspace (`/opd`, `/opd/cases/:id`, `/opd/sla`)
- **OPD Inbox (`/opd`):**
  - Top **Urgent SLA Alert Strip** (shown only when `Overdue` or `< 4h` remaining cases exist; never permanent empty red noise).
  - Compact Astryx `Table` (`density="compact"`) defaulting to `sort=sla_due` + `priority_score`. Overdue rows get a **`3px` left Crimson indicator bar** (never full bright-red row fills that kill readability).
- **Internal Case Dossier & Response Workbench (`/opd/cases/:id`):**
  - **2-Column Operational Split (`7` Dossier / `5` Official Response Composer):**
    - Left: Verified location, `priority_breakdown`, media frames with expandable **OCR Transcripts (`thumbnail_frames[].context`)**, clustered citizen evidence, and authority routing metadata (`authorities[].score`).
    - Right (**Official Response Composer**):
      - Live / pre-submit **AI Reaction Quality Audit** callout: if draft text is generic (*"Terima kasih, akan dikoordinasikan"*), immediately warns in Amber (`Respon Normatif — Timer SLA tidak akan berhenti`) and lists missing elements (`rencana aksi konkret`, `jadwal pengerjaan`, `PIC`).
      - **Closure Gate:**
        - If `sensitivity_tier === "public_service"`: Requires **Proof-of-Action** attachment (field photo / berita acara) before enabling `Tandai Selesai`.
        - If `sensitivity_tier === "sensitive_legal"`: Automatically switches to **Due Process Procedural Form** (`Status Prosedural` select + `Nomor Registrasi` input), explicitly stating investigative details remain confidential.
- **OPD SLA Monitor (`/opd/sla`):** Date range selector (`7h`, `30h`, `90h`), compliance KPI strip, `Overdue` escalation log, `Respon Normatif` rejection history, and active citizen disputes (`Sanggah Penyelesaian`).

### 6.7 Independent Verifier Console (`/verifier/*`)
- **Gate Moderation Queue (`/verifier`):** Filterable by `tier` (`sensitive_legal`, `public_service`, `needs_evidence`), `confidence` (`low`, `medium`, `high`), and `prov`. Displays `age in queue`, `decision_reason`, and `priority_score` prominently.
- **OSINT Inspection Workbench (`/verifier/review/:id`):**
  - **3-Region Layout** (2 side-by-side scrollable panes + persistent bottom **Gate Decision Dock**):
    - **Left Pane (Raw Evidence & 2A/2B Telemetry):** Original `post` caption, source platform & link, media frames + OCR text, pruned `comments`, `validations.first` 2A scores, `osint` execution telemetry (`model`, `decision_model`, `duration_seconds`), and a muted disclosure block showing `like_count` / `comment_count` labeled *"Kontras Viralitas (Dikecualikan dari Priority Score)"*.
    - **Right Pane (Editable Structured Output):** Live form pre-filled from `validations.second` allowing the verifier to tighten **PII redaction** in `context`, correct `location` (`provinsi`, `kecamatan`, `jalan`), adjust `authorities[]`, or update `sensitivity_tier`.
    - **Persistent Bottom Decision Dock:** Mandatory `Alasan Audit Publik (Wajib diisi)` input paired with three clearly differentiated actions:
      - **Setujui & Terbitkan** (`Button` Primary)
      - **Pindahkan ke Butuh Bukti** (`Button` Secondary)
      - **Tolak Laporan** (`Button` Destructive outline -> triggers Astryx `AlertDialog` confirmation)
- **Contributions (`/verifier/contributions`) & Governance Audit (`/verifier/audit`):** Compact split-review tables for pending citizen **Tambah Bukti** / **Sanggah Penyelesaian** submissions and the full internal audit trail (including `reject` records and PII edit diffs).

---

## 7. Bespoke Eval Grand Domain Components (Astryx Composition Blueprint)

Build these 8 signature components by composing `@astryxdesign/core` primitives and `tokens.stylex` variables. Do not reinvent accessible dialogs, tabs, popovers, or tables from scratch.

| Component | Astryx Primitives Composed | Visual & Behavioral Contract |
| :--- | :--- | :--- |
| **`PriorityScoreMeter`** | `HStack`, `Stack`, `Text`, `Tooltip` / `Popover` | Displays `0.73` in `IBM Plex Mono` (`700`, `tabular-nums`) beside a `6px` height dual-segment horizontal bar: Navy (`#1E3872` / `#64C3C1` dark) for `urgency_impact` (`0.65` weight) + Teal/Amber for `evidence_completeness` (`0.35` weight). Tooltip breaks down exact sub-scores and states *"Bebas metrik viralitas"*. |
| **`PublicSLAClock`** | `HStack`, `Text` | Monospace countdown/elapsed timer (`tabular-nums`). In full dossier rail mode: unboxed large `22px` tabular timer + crisp inline semantic status row (no rounded alert box). In compact/table mode: clean inline monospace status. Four states: `On Track` (Green), `Mendekati Batas` (Amber), `Overdue / Unanswered` (Crimson), `Selesai` (Green check). |
| **`ReactionAuditCallout`** | `Stack`, `Text` | Flush `0px`-radius left `3px` vertical bar accent on OPD replies. Substantive replies get a calm Teal/Green check stamp (`Respon Substantif Terverifikasi`); normative replies get an Amber `#E8B931` border-left block (`Respon Normatif — Butuh Rencana Aksi`) listing exact missing operational details. |
| **`CivicReportCard`** | `Stack`, `HStack`, `Heading`, `Text` | **StackOverflow-style flush ledger row** (`border-bottom: 1px solid var(--color-border)`, `gap: 0`, `0px` radius, `box-shadow: inset 3px 0 0` left status accent). Desktop 2-column anatomy: left compact stats column (`priority_score`, SLA status, response count) + right content column (clickable case title, 2-line clamped redacted `context`, bottom bar with inline dot-categories on left and routed authority + date on right). **Zero social counters.** |
| **`PIIRedactedText`** | `Text` + inline span | Renders redacted entities (`[NAMA TEREDAKSI]`, `[NO. TELP TEREDAKSI]`, `[PLAT TEREDAKSI]`) as crisp `IBM Plex Mono` `12px` inline `2px`-radius chips on `--color-background-muted` — transparent, dignified, never messy black censor bars. |
| **`DueProcessCard`** | `Stack`, `HStack`, `Text` | Dedicated indigo-slate (`--color-info`) flush `0px`-radius left-bordered procedural block on `sensitive_legal` threads showing official registration status (*"Dalam Penyelidikan — No. Reg X"*), authority, and concise *Due Process of Law* notice. |
| **`ModeratedEvidenceBar`** | `Stack`, `Button`, `Text` | Unboxed ledger section replacing any comment box on `/r/:report_id`. Houses equal `100%` full-width rectangular (`2px`) **Tambah Bukti** (Primary) + **Sanggah Penyelesaian** (Secondary, disabled with tooltip until `Selesai`) + 1-line governance footnote. |
| **`NeedsEvidenceClusterCard`** | `Stack`, `HStack`, `Button`, `Text` | Flush StackOverflow-style ledger row (`border-bottom: 1px solid var(--color-border)`, `inset 3px 0 0 var(--color-warning)`) for `/needs-evidence` showing approximate area, incident summary, inline missing-evidence checklist, and right-aligned **Kontribusi Bukti** CTA. |

---

## 8. Microcopy, Voice & Iconography Standards

### 8.1 Civic Editorial Voice (Bahasa Indonesia First)
All citizen-facing and OPD-facing labels use clear, institutional **Bahasa Indonesia**, retaining technical domain terms (`SLA`, `Audit Log`, `Proof-of-Action`, `OSINT`) only where already standardized in `docs/sitemap.md` and `README.md`.

| Principle | Avoid (Slop / Sensational / Vague) | Use Instead (Eval Grand Standard) |
| :--- | :--- | :--- |
| **Anti-Viral Neutrality** | *"Laporan Viral Hari Ini 🔥"* | *"Laporan Prioritas Tertinggi (Berbasis Urgensi & Bukti)"* |
| **SLA Breaches** | *"Pemda Mangkir / Tidak Peduli!"* | *"Overdue / Unanswered — Melewati batas SLA 24 jam"* |
| **AI Reaction Audit** | *"AI mendeteksi jawaban palsu!"* | *"Respon Normatif — Belum memuat rencana aksi, jadwal, atau PIC"* |
| **Due Process (`sensitive_legal`)** | *"Kasus Pelanggaran Oknum Terbongkar"* | *"Laporan Sensitif (Due Process) — Dalam Penyelidikan, No. Reg X"* |
| **Empty States** | *"Tidak ada data."* | *"Belum ada laporan yang membutuhkan bukti tambahan di Jawa Barat saat ini."* |
| **Action Labels** | *"Submit"*, *"Kirim Komentar"* | *"Kirim Bukti Tambahan"*, *"Ajukan Sanggahan"*, *"Terbitkan Laporan"* |

### 8.2 Iconography Rules
- Use **one unified icon set** across the entire application (Astryx built-in icons or `lucide-react` at uniform `strokeWidth={1.75}`). Never mix filled Material icons with thin Feather icons or emojis.
- Standard sizes only: `16px` (inline with `14px` text, badges, table actions), `20px` (navigation items, drawer close, KPI icons), `24px` (empty-state anchors max).
- Every icon-only `IconButton` requires an accessible `aria-label` in Bahasa Indonesia and a `Tooltip`.

---

## 9. Responsive Breakpoints, Accessibility & Performance

### 9.1 Indonesian Mobile-First Reality
Most Indonesian citizens open `/`, `/p/*`, and `/r/*` from mid-range Android smartphones (`360px–412px` viewport) on mobile data, while OPD responders and Verifiers operate primarily on `1280px–1440px` desktop monitors.

| Breakpoint | Range | Primary Audience Focus | Layout Behavior |
| :--- | :--- | :--- | :--- |
| **`sm` (Mobile)** | `< 640px` | Citizens on Android/iOS | Single column, `16px` page gutters, `Bottom Sheet` for Evidence/Dispute forms, sticky compact SLA bar on `/r/:id`, minimum `44×44px` touch targets, horizontally scrollable filter chips. |
| **`md` (Tablet)** | `640px – 1023px` | Field officers / citizens | 2-column KPI strips, slide-over sidebar drawer for `/opd`, stacked dossier panes on `/verifier/review/:id`. |
| **`lg` (Laptop)** | `1024px – 1279px` | OPD & Verifier standard | Full 8/4 dossier split on `/r/:id`, persistent `240px` OPD rail, 2-pane + bottom dock on `/verifier/review/:id`. |
| **`xl` (Workbench)** | `≥ 1280px` | Verifier & Scorecard power users | `1200px` centered public canvas (`1440px` max for `/opd/*` and `/verifier/*` tables); zero unconstrained text lines (`<= 72ch`). |

### 9.2 Accessibility & Resilience Guardrails
- **Contrast:** Minimum `4.5:1` for normal text, `3.0:1` for UI borders/controls (enforced by Section 4.2 palette).
- **Keyboard & Screen Readers:** Skip-to-content link at top of DOM; logical heading hierarchy (`H1 -> H2 -> H3`, never skipping levels); `aria-live="polite"` regions on live AI Reaction Quality Audit feedback and SLA status updates; full keyboard focus trapping inside Astryx `Dialog` and `Drawer`.
- **Media Performance:** Always serve proxied, resized thumbnails via `services/core` with explicit `width`/`height` aspect-ratio containers (`16:10` or `4:3`) to guarantee zero layout shift (`CLS ≈ 0`) and fast loads over 4G.

---

## 10. Pre-Ship Anti-Slop Audit Checklist (`apps/web`)

Before any new page, template, or component in `apps/web` is marked complete, verify every item below:

- [ ] **Astryx First:** Built with `@astryxdesign/core` primitives and semantic tokens (`--color-*`, `--spacing-*`, `--radius-*`) — zero hardcoded hex colors or raw Tailwind-style utility sprawl outside theme definitions.
- [ ] **Zero Slop Visual Check:** No purple/indigo glows, no glassmorphism cards, no gradient text, no `Inter` fallback, no raw emojis as UI icons, **no Card + Border + Border-Radius box slop** (public pages use flat canvas + `1px` structural hairlines + flush StackOverflow-style rows).
- [ ] **Brand Alignment:** Logo clearspace and dark/light treatment follow Section 3.2; `#64C3C1` and `#E8B931` are NEVER used as foreground text on light backgrounds.
- [ ] **Anti-Viral & Anti-Trial Compliance:** Public views contain zero `like_count`, zero `comment_count`, zero uploader identities, and zero free-form comment boxes.
- [ ] **Data Honesty:** Every number, badge, and timestamp binds to a real field from `CoreReportPayload` / `services/core` APIs in [docs/sitemap.md](./sitemap.md).
- [ ] **8-State Coverage:** Loading skeletons, empty states, error states, `focus-visible` rings, and gated-disabled tooltips are implemented and tested.
- [ ] **Role Clarity:** Switching between Public, `/opd/*`, and `/verifier/*` shows the correct environmental ribbon, density, and RBAC boundaries.
- [ ] **Mobile & Contrast Pass:** Verified at `375px` and `1440px` in both Light (default) and Dark modes with zero horizontal overflow and ≥ `4.5:1` text contrast.
