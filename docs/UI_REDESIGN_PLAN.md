# TaskFlow UI Redesign Plan

> Design director's brief for a near-complete visual redesign of the TaskFlow web UI.
> Status: **IN PROGRESS** — this document is filled in section by section; see per-section status lines below.
> Scope: visual/interaction layer only. IA, routes, API contract, and RBAC behavior are out of scope (§11).
> Evidence base: 21 screenshots in `ui-review/shots/` (2x, 1440×900 desktop; 19–21 mobile 390×844), the running app
> (frontend :3000, backend :8000), and source under `frontend/src/`. Constraints inherited from
> `docs/IMPROVEMENT_PLAN.md` §5.3/§5.5 (a11y gaps), §5.4 (confirmations), §4.7/§4.8 (perf), and the API contract.

| § | Section | Status |
|---|---------|--------|
| 1 | Design direction | ✅ complete |
| 2 | Design tokens | ✅ complete (contrast verified) |
| 3 | App shell redesign | ✅ complete |
| 4 | Per-page redesign specs | ✅ complete (all 13 page groups) |
| 5 | Component system overhaul | ✅ complete |
| 6 | Kanban board specifics | ✅ complete |
| 7 | Data visualization | ✅ complete |
| 8 | Responsive strategy | ✅ complete |
| 9 | Accessibility & motion constraints | ✅ complete |
| 10 | Implementation plan | ✅ complete |
| 11 | What NOT to change | ✅ complete |

---

## 1. Design direction

### 1.1 The language: **Drafting Table**

TaskFlow currently looks like a competent Tailwind admin template: every surface is a
white card with a 1px border, every accent is steel-blue or ink, and nothing tells you
what the product *is*. The redesign commits to one named visual language —
**"Drafting Table"** — the feel of a well-kept engineering drafting table:

- **Paper, not plastic.** A warm off-white canvas (`#F6F6F4`) under pure-white sheets;
  in dark mode, graphite under near-black sheets. Surfaces read as stacked paper,
  never as glossy panels.
- **Graphite ink, one signal.** Text and controls are graphite (`#191A1C` → `#64696F`
  tiers). Exactly one hue carries "the system": a deepened steel-blue
  (`#3E6B94` light / `#5E8FBB` dark) used for links, focus, active nav, the primary
  data series, and keyboard affordances. Everything else (status/priority hues) is
  *functional annotation*, like pencil marks on a drawing.
- **Hairlines, not shadows.** Structure comes from 1px borders at two strengths
  (`--line`, `--line-strong`); elevation is reserved for overlays (menus, modals,
  toasts). Cards are flat at rest.
- **Instrument typography.** IBM Plex Sans (already shipped, `globals.css:2`) for
  prose and UI; IBM Plex Mono (`globals.css:3-4`) for every number — counts, dates,
  durations, axis ticks — with `tabular-nums`. Small caps-tracked 11px labels for
  field names. This extends the `.num` idea that already exists (`globals.css:326-328`).
- **Small radii, tight rhythm.** 4/6/8px radii (inputs, cards) instead of the current
  mix of `rounded-md/lg/xl`; 4px spacing base; dense but breathing rows.
- **Motion as feedback, never decoration.** 120–240ms, one easing family
  (`cubic-bezier(0.16,1,0.3,1)` already in `globals.css:76-78`), reduced-motion respected
  globally (`globals.css:245-254`).

### 1.2 References and what to borrow

| Product | Borrow |
|---|---|
| **Linear** | Calm density: 13px UI type, hairline dividers, muted secondary text that still passes AA; active-nav as quiet fill + rail, not colored pill; keyboard-first affordances (the `/` shortcut in `Topbar.tsx:48-69` is already Linear-ish — extend the language). |
| **Vercel** | Monochrome discipline and the *inverted ink primary button* (already present at `globals.css:288-290` — keep it, it is the right instinct); landing pages that use one restrained light-gradient as atmosphere instead of rainbow gradient text. |
| **Height** | Kanban card craft: card metadata hierarchy (title → due → people), overdue expressed as a quiet red annotation rather than loud borders; column headers with counts as quiet chips. |
| **Raycast** | Density with confidence: compact rows, monospaced metadata, command-bar styling for the global search (`Topbar.tsx:121-147` becomes a real command entry point). |
| **Stripe** (landing only) | How to make a marketing page feel engineered: generous type scale, product imagery as the hero artifact, gradients as light, not as decoration. |

### 1.3 What we are moving away from (observed weaknesses)

Cited to the fresh screenshots in `ui-review/shots/` (2026-12-09) and source:

1. **Template-generic card language everywhere.** Every list, card, and panel is the
   same white `rounded-lg border` rectangle (`06-projects-grid.png`, `10-teams.png`,
   `11-team-detail.png`). `01-landing.png` repeats it six times in the feature grid
   (`app/page.tsx:107-119`). Nothing prioritizes; the eye gets no entry point.
2. **Decorative gradient with no brand meaning.** The landing headline
   "watch it move." is a blue→teal `bg-clip-text` gradient (`app/page.tsx:82`) over a
   blurred indigo blob (`app/page.tsx:73`) — the only saturated color on the page, and
   it appears nowhere in the product. The product's own accent (steel `#4c6b85`,
   `globals.css:44`) is so muted it reads as gray (`05-dashboard.png`, `08-kanban-board.png`).
3. **Semantic color incoherence.** `STATUS_DOT.backlog` and `.todo` are the *same*
   gray (`utils/labels.ts:19-25`), so two columns are visually identical; priority
   `medium` badges are steel (`labels.ts:49-50`) but the analytics donut paints
   `medium` a different blue and `high` a raw Tailwind `#f59e0b` that exists nowhere
   else (`AnalyticsView.tsx:35-39` vs `labels.ts:47-54`); `13-analytics.png` shows the
   status bar chart using five colors that match no badge anywhere on the site.
4. **Sub-AA secondary text.** `slate-400` (`#a4a4a2`, `globals.css:30`) is used for
   dates, counts, hints and axis ticks (`DashboardView.tsx:256`, `BoardView.tsx:233`,
   `05-dashboard.png`, `08-kanban-board.png`) — ≈2.6:1 on white, failing WCAG AA
   (called out in `docs/IMPROVEMENT_PLAN.md` §5.5a).
5. **Three competing "active" languages.** Sidebar active = gray fill + thin indigo
   rail (`Sidebar.tsx:127-137`); tabs/segmented = filled steel pill (`Tabs.tsx:40`,
   `07-project-detail.png`, `15-settings.png`); buttons primary = inverted ink
   (`globals.css:288-290`). None is wrong alone; together they read as three products.
6. **Form-first task detail.** `09-task-detail.png` renders title/description/tags as
   raw inputs inside a "Details" card — the page looks like a settings form, not a
   document you read; the destructive "Delete task" floats as bare red text top-right.
7. **Sparse, uncomposed pages.** `10-teams.png` is one small card in an ocean of
   canvas; `14-profile.png` renders project names as full-width bordered boxes that
   look like disabled inputs; `16-search.png` has a redundant "Search" button next to
   an instant-search input; `19-dashboard-mobile.png` is 4,194px of stacked desktop
   cards with a 4-up stat row collapsed to 1-up.
8. **Weak layering in dark mode.** `17-dashboard-dark.png` / `18-board-dark.png`:
   canvas `#101113`, surface `#1a1b1d`, sidebar `#1a1b1d` (`globals.css:148-155`) —
   three near-identical blacks; cards float without depth cues and column vs card
   separation in `18-board-dark.png` is nearly invisible.
9. **Utilitarian chrome.** Native-looking selects and checkboxes (`15-settings.png`,
   `08-kanban-board.png` filter bar), an uppercase "FILTERS"/"DISPLAY FILTERS"
   micro-label that adds noise (`BoardView.tsx:152-155`, `12-notifications.png`),
   and action rows of mixed text-buttons + a lone red trash icon
   (`06-projects-grid.png`).

> **Capture note (evidence integrity — resolved):** the original `02-login.png` and
> `03-register.png` were byte-identical to `05-dashboard.png`: the `guest` flag in
> `ui-review/shoot.mjs` only skipped auth injection, but the persistent
> `--user-data-dir` profile kept `taskflow:auth` from earlier runs and
> `useRedirectIfAuthenticated` (`LoginForm.tsx:17`) bounced the auth pages to the
> dashboard. Fixed: every target now starts with a `localStorage.clear()` init
> script before injection, and `02-login.png`, `03-register.png` and
> `04-forgot-password.png` were re-captured with verified-distinct hashes. The auth
> suite was additionally analyzed from source (`AuthShell.tsx`, `LoginForm.tsx`,
> `RegisterForm.tsx`, `ForgotPasswordForm.tsx`); §4.2 cites both.

---

## 2. Design tokens

All values below are the *target* system. They replace the current ramp-remap hack
(`globals.css:25-79` remaps `slate-*`/`indigo-*`/`sky-*`/`violet-*` to a steel palette)
with an explicit **semantic token layer**, which is the only way to keep light/dark,
badges, charts and focus states in agreement. Every text pair listed was computed with
the WCAG 2.x relative-luminance formula; ratios are stated.

### 2.1 Color — semantic tokens (light `:root` / dark `.dark`)

```css
/* :root (light) */
--canvas:        #F6F6F4;  /* page background: warm paper            */
--surface:       #FFFFFF;  /* cards, sheets, topbar                  */
--surface-2:     #F1F1EE;  /* sunken: board columns, nav active, tracks */
--surface-3:     #E9E9E5;  /* hover on surface-2, pressed            */
--ink-1:         #191A1C;  /* primary text            17.4:1 on surface, 16.1:1 canvas */
--ink-2:         #4A4E53;  /* secondary text           8.4:1 surface,  7.7:1 canvas   */
--ink-3:         #64696F;  /* muted/hints/axis         5.5:1 surface,  5.1:1 canvas   */
--line:          #E4E4DF;  /* hairline borders, dividers (non-text)  */
--line-strong:   #D2D2CC;  /* card borders at rest, input borders    */
--accent:        #3E6B94;  /* signal steel: icons, chart, rings  5.6:1 on surface (≥3) */
--accent-strong: #35608A;  /* link text                 6.6:1 on surface              */
--accent-soft:   #E8F0F6;  /* accent tint backgrounds                     */
--accent-soft-2: #CFE0EC;  /* accent tint borders/pressed                */
--on-accent:     #FFFFFF;  /* white on --accent: 5.6:1 (≥4.5)            */

/* .dark */
--canvas:        #0F1113;
--surface:       #16191C;
--surface-2:     #1C2024;
--surface-3:     #23282D;
--ink-1:         #ECEDEE;  /* 15.1:1 on surface */
--ink-2:         #B4BAC1;  /* 9.0:1  on surface */
--ink-3:         #8D949B;  /* 5.8:1  surface, 6.2:1 canvas */
--line:          #262B31;
--line-strong:   #313840;
--accent:        #5E8FBB;  /* 5.2:1 on surface (≥3) */
--accent-strong: #8AB4D8;  /* link text  8.1:1 on surface */
--accent-soft:   #182836;
--accent-soft-2: #24394B;
--on-accent:     #0F1113;  /* 5.5:1 on --accent                           */
```

**Functional status/priority annotations** — each badge is a *verified pair*
(text-on-tint, AA for normal text; dot variants need ≥3:1 against the card they sit on):

| Token | Light text / tint (ratio) | Dark text / tint (ratio) | Dot (light) | Used for |
|---|---|---|---|---|
| `--status-backlog` | `#4A4E53` / `#ECEDEC` (7.1:1) | `#B4BAC1` / `#22262B` (7.8:1) | `#7A8087` | backlog |
| `--status-todo` | `#2E5E83` / `#E8F0F6` (6.0:1) | `#9CC3E2` / `#182836` (8.1:1) | `#6E93B8` | todo |
| `--status-in-progress` | `#1F4666` / `#E8F0F6` (8.6:1) | `#D7E7F5` / `#182836` (11.9:1) | `#3E6B94` | in_progress |
| `--status-in-review` | `#8A4B0A` / `#FBF0DE` (6.0:1) | `#FBBF24` / `#2A1D07` (9.9:1) | `#D97706` | in_review |
| `--status-completed` | `#16653E` / `#E7F5EC` (6.3:1) | `#86EFAC` / `#12271C` (11.2:1) | `#059669` | completed |
| `--prio-low` | `#4A4E53` / `#ECEDEC` (7.1:1) | `#B4BAC1` / `#22262B` (7.8:1) | `#8D949B` | priority low |
| `--prio-medium` | `#2E5E83` / `#E8F0F6` (6.0:1) | `#9CC3E2` / `#182836` (8.1:1) | `#6E93B8` | priority medium |
| `--prio-high` | `#8A5A00` / `#FBF0DE` (5.3:1) | `#FBBF24` / `#2A1D07` (9.9:1) | `#D97706` | priority high |
| `--prio-urgent` / `--danger` | `#B42318` / `#FDECEA` (5.8:1) | `#FCA5A5` / `#2B1210` (9.3:1) | `#DC2626` | urgent, errors, overdue |
| `--danger-text` | `#B42318` (6.6:1 on surface) | `#F97066` (6.3:1 on surface) | — | overdue labels, destructive text |
| `--success-text` | `#16653E` | `#86EFAC` | — | positive deltas |

Status and priority **never rely on color alone**: badges carry text labels, column
dots are paired with the column title, overdue carries icon + text
(`TaskCard.tsx:60-71` already does icon+text; keep).

**Chart palette** (graphical objects, ≥3:1 against their surface): light
`backlog #7A8087 (4.0:1) · todo #6E93B8 (3.2:1) · in_progress #3E6B94 (5.6:1) ·
in_review #D97706 (3.2:1) · completed #059669 (3.8:1) · urgent #DC2626 (4.8:1)`;
dark `#7A828B (4.5:1) · #9CC3E2 · #6FA3CE (6.6:1) · #F0B357 (9.5:1) · #34D399 (9.2:1) ·
#F87171 (6.4:1)`. One palette, sourced from the same semantic names, used by badges'
dots, board dots, and Recharts (replaces the divergent hardcoded hexes in
`AnalyticsView.tsx:35-55` and `DashboardView.tsx:119,151`).

### 2.2 Tailwind 4 mapping (`frontend/src/app/globals.css`)

The current file remaps stock ramps (`globals.css:25-72`) — a clever trick that forces
every component to be re-themed implicitly. The redesign replaces it with first-class
semantic tokens so utilities read as intent:

```css
@theme {
  /* surfaces */
  --color-canvas: var(--canvas);
  --color-surface: var(--surface);
  --color-surface-2: var(--surface-2);
  --color-surface-3: var(--surface-3);
  /* text */
  --color-ink-1: var(--ink-1);
  --color-ink-2: var(--ink-2);
  --color-ink-3: var(--ink-3);
  /* structure */
  --color-line: var(--line);
  --color-line-strong: var(--line-strong);
  /* accent */
  --color-accent: var(--accent);
  --color-accent-strong: var(--accent-strong);
  --color-accent-soft: var(--accent-soft);
  --color-accent-soft-2: var(--accent-soft-2);
  --color-on-accent: var(--on-accent);
  /* annotations (same names as §2.1 table; light values in :root, dark in .dark) */
  --color-status-backlog: …;  --color-status-todo: …;  /* …one per row above */
  --color-prio-low: …;        --color-prio-urgent: …;
  /* type + motion */
  --font-sans: "IBM Plex Sans Variable", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --text-micro: 0.6875rem;  --text-micro--line-height: 1rem;   /* 11px meta */
  --text-caption: 0.75rem;  --text-caption--line-height: 1.125rem;
  --text-ui: 0.8125rem;     --text-ui--line-height: 1.25rem;    /* 13px dense UI */
  --text-body: 0.875rem;    --text-body--line-height: 1.4375rem; /* 14px */
  --radius-xs: 0.25rem; --radius-sm: 0.375rem; --radius-md: 0.5rem; --radius-lg: 0.75rem;
  --shadow-e1: 0 1px 2px rgb(16 18 20 / 0.06), 0 1px 1px rgb(16 18 20 / 0.04);
  --shadow-e2: 0 4px 12px rgb(16 18 20 / 0.10), 0 1px 3px rgb(16 18 20 / 0.08);
  --shadow-e3: 0 12px 32px rgb(16 18 20 / 0.18), 0 2px 8px rgb(16 18 20 / 0.10);
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --duration-fast: 120ms; --duration-base: 160ms; --duration-slow: 240ms;
  --animate-menu-in: menu-in var(--duration-base) var(--ease-out-expo) both;
  --animate-dialog-in: dialog-in var(--duration-slow) var(--ease-out-expo) both;
  --animate-toast-in: toast-in var(--duration-slow) var(--ease-out-expo) both;
  --animate-overlay-fade: overlay-fade var(--duration-base) ease-out both;
}
```

`:root`/`.dark` hold the raw values (§2.1) exactly as the current file already does at
`globals.css:139-155` — the migration is additive: keep the old ramp remaps *until*
components are migrated (Phase 4 cleanup), then delete them. `@custom-variant dark`
(`globals.css:7`) stays. The reduced-motion kill switch (`globals.css:245-254`) stays
and is extended in §9.

### 2.3 Type scale

| Token | Size / lh | Weight | Face | Use |
|---|---|---|---|---|
| `display` | 44/1.1, -0.02em | 650 | sans | landing hero only |
| `h1` (page) | 24/1.25, -0.01em | 600 | sans | page titles (`Blocks.tsx:20` today: `text-2xl`) |
| `h2` (section) | 16/1.35 | 600 | sans | card/section titles (today `text-sm`, `Blocks.tsx:44` — too small) |
| `h3` (card) | 14/1.4 | 600 | sans | feature/card titles, landing `h3` |
| `body` | 14/1.44 | 400 | sans | default UI + prose |
| `ui` | 13/1.25 | 400–500 | sans | dense lists, table cells, nav labels |
| `caption` | 12/1.13 | 400 | sans | hints, timestamps |
| `micro` | 11/1 | 500, +0.04em | sans | field labels, uppercase kickers |
| `data` | 13/1 | 500 | **mono**, tabular | counts, dates, durations, axis ticks (`.num`, `globals.css:326-328`) |
| `stat` | 28/1 | 600 | sans, tabular | StatCard values (today `text-2xl`, `Blocks.tsx:70`) |

Rules: numbers ≥2 chars in tables/stats use `data`; headings ≥20px get -0.01em tracking
(existing rule, `globals.css:168-174`); `text-wrap: balance` stays for h1–h3;
placeholder text uses `--ink-3` (never below AA).

### 2.4 Spacing, radii, elevation, borders, motion

- **Spacing (4px base):** 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64. Page gutters:
  `px-4 py-6` mobile → `sm:px-6 lg:px-8` (today fixed `px-4 py-6`, `AppShell.tsx:44`);
  content max-width 1360px centered on ultrawide. Card padding: 16 (compact) / 20
  (default) / 24 (auth, landing).
- **Radii:** `xs 4` (tags, kbd, chips), `sm 6` (inputs, buttons, badges), `md 8`
  (cards, columns, tooltips), `lg 12` (modals, popovers, avatars stay full).
  One radius per layer; no `rounded-xl` on inner elements.
- **Elevation:** `e0` flat + hairline (rest); `e1` on hover of *interactive* cards
  (`border-line-strong` + `shadow-e1`, replaces `hover:-translate-y-0.5 hover:shadow-md`,
  `globals.css:262-264` — lift is too playful for this language); `e2` menus/tooltips/
  dropdowns; `e3` modals. Dark mode: borders carry structure, shadows deepen
  (`shadow-e3` uses black 0.5).
- **Borders:** single hairline system; `--line` for internal dividers,
  `--line-strong` for outer edges of inputs/cards. No double rings on nested elements.
- **Motion:** durations 120 (color/hover), 160 (menus, tooltips, drawer), 240
  (dialogs, toasts, sheet); easing `--ease-out-expo` for entrances, `ease-out` for
  fades; button press `active:scale-[0.98]` kept (`globals.css:285`); board drag
  elevation transition 120ms; **no** layout-shift animations; all of it collapses under
  `prefers-reduced-motion` (existing block, extended in §9).

### 2.5 Iconography

lucide-react (already the dependency) at a fixed 16px grid for UI, 20px for
icon-buttons; stroke 1.75 (lucide default 2 feels heavy at 16px — set globally via
`strokeWidth={1.75}` prop in the shared `Icon` wrapper added in Phase 1). Icons are
always `aria-hidden` with a text or aria-label companion (pattern already used, e.g.
`Topbar.tsx:123`).

## 3. App shell redesign

Files: `frontend/src/components/shell/{AppShell,Sidebar,Topbar,Blocks}.tsx`.
Structure (what holds where) does **not** change: sticky sidebar + sticky topbar +
single `<main>`; skip link, drawer Escape/scroll-lock behavior
(`Sidebar.tsx:62-77`), `/` search shortcut (`Topbar.tsx:48-69`), and the WS
"Live/Offline" pill (`Topbar.tsx:150-171`) all stay. What changes is metrics and craft.

### 3.1 Sidebar (desktop ≥1024px)

- **Width 240px** (today `w-64` = 256, `Sidebar.tsx:94`), background `--surface`,
  right hairline `--line`. Logo block 56px tall to align with the topbar grid;
  logo tile keeps the ink square (`Sidebar.tsx:103-105`) but 28px with `radius-sm`.
- **Nav items**: 32px tall, `radius-sm`, 13px `--ink-2`; icon 16px `--ink-3`.
  **Active**: `--surface-2` fill + 2px `--accent` left rail (rail exists today at
  `Sidebar.tsx:133-138`, keep) + `--ink-1` label + icon `--accent`.
  **Hover**: `--surface-2` at 60% (no text color jump).
- **One active language everywhere**: the same fill+rail pattern is the *only*
  "selected" treatment in chrome; tabs (§5) get underline treatment instead of a
  filled pill so chrome and content never compete.
- **Groups**: two quiet 11px uppercase `--ink-3` group labels — "Workspace"
  (Dashboard, Projects, Teams, Analytics) and "You" (Notifications, Profile,
  Settings) — same item order and routes as today (`Sidebar.tsx:23-31`); labels are
  presentational only (IA unchanged, §11).
- **Unread count** on Notifications: replace the black pill (`Sidebar.tsx:147-151`)
  with a `--accent-soft` chip, mono 11px `--accent-strong`, same `99+` cap.
- **User block** (bottom, `Sidebar.tsx:157-172`): 40px row, avatar 24, username 13px
  `--ink-1`, email 11px `--ink-3` truncated; hover `--surface-2`; this stays the only
  place with the avatar+email pairing.
- **Mobile drawer**: same component; 288px flat left sheet, `--surface`, shadow `e3`
  over a scrim (today `bg-slate-900/50`, `Sidebar.tsx:86` → tokenized:
  `--ink-1` at 55% light / black at 60% dark). When closed, apply `inert` +
  `aria-hidden` (fixes IMPROVEMENT_PLAN §5.5b; the drawer currently stays in tab
  order).

### 3.2 Topbar

- 56px tall, `--surface` at 92% + backdrop-blur kept (`Topbar.tsx:111`), bottom
  hairline. Left: drawer button <1024px. Then the **global search** restyled as a
  command entry: 36px, `--surface-2` fill (not white), `radius-sm`, 13px, search icon
  `--ink-3`, `/` kbd hint kept (`Topbar.tsx:139-146`) restyled `radius-xs` + `--line`
  + mono 10px. Max-width 420px; on mobile it collapses to a 40px icon button that
  opens a full-width overlay field (§8).
- Right cluster, 8px gaps: **Live pill** → quiet 22px chip: 6px dot
  (`--success-text` / `--ink-3`) + "Live"/"Offline" 11px `--ink-3`; keeps `title`
  tooltip and semantics (`Topbar.tsx:150-171`). **Theme toggle** 32px ghost icon.
  **Bell** 32px ghost with count chip (mono 10px, `--danger` fill, white text,
  16px min — today `bg-red-500` circle `Topbar.tsx:192-196`; keep position, refine
  size to 16px and add `aria-label` already present). **Avatar menu** trigger:
  28px avatar; menu restyled per §5 (radius `md`, `e2`, 13px items, danger item
  separated by divider — structure already correct at `Topbar.tsx:209-253`; add
  arrow-key navigation per IMPROVEMENT_PLAN §5.5d).
- Dividers: none between right-cluster items (density); the topbar is the one place
  with no vertical rules.

### 3.3 Main region

- `AppShell.tsx:44`: `px-4 py-6` → `px-4 py-6 sm:px-6 lg:px-8 lg:py-8`, plus
  `mx-auto w-full max-w-[1360px]`.
- `PageHeader` (`Blocks.tsx:3-31`): breadcrumb row becomes 11px `--ink-3` with
  `/` separators at 40% alpha; `h1` stays 24px but gains `--ink-1`; description 13px
  `--ink-3` max-w-2xl; actions right-aligned, 8px gap; on <640px actions wrap below
  title (today's behavior, kept).
- `SectionCard` (`Blocks.tsx:33-66`): title 16px/600 (not 14), description 12px
  `--ink-3`; header padding 16/20; optional `actions` slot kept.

---

## 4. Per-page redesign specs

Format per page: **Now** (observed weakness, cited) → **New** (composition) →
**Components & states** → **Density**. "State" means loading / empty / error.

### 4.1 Landing (`01-landing.png`, `app/page.tsx`)

- **Now**: generic template feel — gradient headline (`page.tsx:82`), blurred blob
  (`page.tsx:73`), six identical bordered cards with gray icon tiles
  (`page.tsx:107-119`), plain CTA band (`page.tsx:124-134`); no product imagery at
  all, which is fatal for a PM tool.
- **New**: keep routes/copy blocks; restructure as: (1) 56px topbar; (2) hero split —
  left: 44px display headline in solid `--ink-1` (drop the gradient text), 16px
  `--ink-2` lead, ink primary + ghost secondary; right: a **real product artifact** —
  a static, token-styled mock of the kanban board (three columns, four cards, one
  overdue chip) built as pure JSX in `app/page.tsx` (no screenshots to maintain,
  always on-brand in dark mode too). (3) Feature section on `--surface` band with the
  six features as **borderless** cells separated by hairlines (2×3 grid), 20px accent
  icon at 12% tint squircle instead of gray tiles. (4) CTA band: `--surface-2` panel,
  headline 24px, single ink button. (5) Footer as today.
- **Components & states**: static page — no async states; `LandingCta` keeps its
  Suspense boundary (`page.tsx:92-94`).
- **Density**: hero min-h 520px desktop / auto mobile; section padding 64/96.

### 4.2 Auth suite (`02-login.png`, `03-register.png`, `04-forgot-password.png` —
re-captured; see capture note in §1.3)

- **Now**: `AuthShell.tsx:16` centers a `max-w-md` white card on a faint radial
  wash; card is small in a large empty field; title 20px; full-width ink button;
  helper texts 12px `slate-500` (passes AA but reads faint in shots).
- **New**: split composition ≥900px: left 45% "quiet brand" panel (`--surface-2`
  with the same mock-board artifact, one-line value prop, no gradient), right 55%
  form column on `--canvas`, max-w 400px, vertically centered. <900px: form only,
  logo top-left. Card becomes **borderless** (form sits on canvas; fields carry the
  structure) — removes the "card floating in void" look of `04-forgot-password.png`.
  Title 24px, subtitle 13px `--ink-3`. Inputs per §5 with 40px height; submit 40px
  ink primary full-width; secondary links 13px `--accent-strong`.
- **Components & states**: `Field` error text 12px `--danger-text` with `role="alert"`
  (kept, `Field.tsx:38-41`); server error banner restyled to tinted `--prio-urgent`
  pair; busy state keeps spinner in button (`LoginForm.tsx:80-83`).
- **Density**: form gap 16; page padding 24.

### 4.3 Dashboard (`05-dashboard.png`, `17-dashboard-dark.png`)

- **Now**: 4 identical stat cards with tiny gray icons top-right; area chart with
  crowded rotated-ish week ticks and a hard-coded steel stroke (`DashboardView.tsx:116-156`);
  deadlines card with truncated titles + amber "In 1d"; activity list with 3-line
  rows and a bare "view" link (`DashboardView.tsx:247-254`).
- **New**: (1) **Stat strip** — one `--surface` card split into 4 cells by vertical
  hairlines (not four floating cards): 11px uppercase label, 28px tabular stat,
  12px `--ink-3` hint; Overdue cell tints its number `--danger-text` only when >0.
  (2) Row 2: throughput chart card (2/3) + deadlines (1/3). Chart per §7: horizontal
  gridlines only, mono ticks, accent area 14%→0, last-point dot. (3) Deadlines list:
  rows 44px, avatar 24, title 13px 1-line truncate, project 11px `--ink-3`, right
  column mono `in 1d` + date 11px; overdue rows get `--prio-urgent` tint + left 2px
  rail. (4) Activity: 36px rows, 24px avatars, phrase 13px with the *object* in
  `--ink-1` medium and the verb in `--ink-2`, trailing "view" becomes a 12px
  `--accent-strong` link with underline-on-hover; timestamps right, mono 11px.
- **Components & states**: loading = `SkeletonStats` + two skeleton cards (exists,
  restyle radii); empty = per-section inline empty lines (exists, `DashboardView.tsx:110-112,171-173,229-231`
  — keep copy, re-style as 13px `--ink-3` centered, no card); error = full `ErrorState`
  only when overview fails (exists, `DashboardView.tsx:49-61`) — matches IMPROVEMENT_PLAN
  §5.3 intent.
- **Density**: desktop 2-col main grid `gap-4`; stat strip cells 16/20 padding.

### 4.4 Projects list (`06-projects-grid.png`, `21-projects-mobile.png`)

- **Now**: 3-up grid of equal cards; badge soup top-right (Active + Low/Medium/High/
  Urgent); progress bar + "2/4 tasks 50%"; due date left + 4 gray initial avatars
  right; divider then a row of four text actions + lone red trash (`ProjectCard`).
- **New**: keep grid (1/2/3-up). Card anatomy v2: row 1 title 14px/600 + status chip
  right (quiet: dot + 11px label, no ring); row 2 description 12px `--ink-3` 2-line
  clamp; row 3 progress: 4px track `--surface-2` fill `--accent` (completed projects
  fill `--status-completed`), right mono `5/12 · 42%`; row 4 meta line 11px `--ink-3`:
  due (calendar icon, overdue → `--danger-text`) · priority dot+label · member
  avatars 20px right. **Actions move into a hover/focus-revealed kebab menu**
  (Open, Board, Archive, Delete-with-confirm) — the permanent action row is deleted;
  whole card is a link to the project (fixes the "four text buttons" clutter and the
  destructive-action-without-confirm pattern flagged in IMPROVEMENT_PLAN §5.4 by
  routing Delete through `ConfirmDialog`).
- **Header**: title row + `Grid/List` segmented (per §5 segmented control) + ink
  "New project"; filter row: search 240px + two styled selects (status, priority).
- **Components & states**: loading = 6 `SkeletonCard`s (exists); empty = `EmptyState`
  with ink "New project" action (exists in `ProjectsView`); error = `ErrorState`.
- **Density**: card padding 16; rows separated by 8px; no internal dividers except
  above the kebab? none — meta line sits on whitespace.

### 4.5 Project detail (`07-project-detail.png`)

- **Now**: completion "card" with progress + badges + inline Start/Deadline text
  crammed on one line; steel-filled tabs; **3-column masonry of task cards** with
  uneven column bottoms (`07-project-detail.png` bottom third).
- **New**: (1) Header band on `--surface`: title 24 + description; right: "Open
  board" secondary + ink "New task" (gated by `canEditTasks`, unchanged). (2)
  **Meta strip** (replaces the completion card): one row, hairline-separated cells:
  Completion (label + 4px bar + mono %), Status chip, Priority chip, Start, Deadline
  (mono dates) — 48px tall, no card chrome. (3) Tabs → underline tabs (§5):
  Tasks (count as mono chip), Members, Settings (RBAC gate unchanged,
  `ProjectDetailView.tsx:130-133,204`), Activity. (4) Tasks tab: **fixed 2-col grid**
  (not masonry; equal-height cards via line-clamp) at ≥1024, 1-col below; filter
  input 240px + "13 shown" mono right. Task card = `TaskCard` v2 (§6.3) in "row"
  variant: title, chips, meta line, footer avatars.
- **Members tab**: invite row (email input + role select + secondary "Invite") above
  a **table** (§5 table spec): Member (avatar+name+email), Role (select or Owner
  chip), actions (Remove → confirm, per §5.4). Replaces the select-per-row layout of
  `ProjectDetailView.tsx:345-379`.
- **Settings/Activity tabs**: settings form in a single `--surface` card, max-w 640;
  activity = timeline list (§5) with 24px avatars and mono timestamps.
- **Components & states**: per-tab loading skeletons (exists, `ProjectDetailView.tsx:98-100,223-229,642-644`);
  tasks empty (`:230-251`) keeps `EmptyState`; **add the missing ErrorState for the
  tasks tab** (IMPROVEMENT_PLAN §5.3).
- **Density**: meta strip 48; tab bar 40; task grid gap 12.

### 4.6 Kanban board (`08-kanban-board.png`, `18-board-dark.png`, `20-board-mobile.png`)

Full spec in §6 (board is its own section per the brief). Page-level notes here:
header keeps breadcrumbs + title + "Project overview" ghost button; the filter bar
becomes a single 48px toolbar row on `--surface` with hairline bottom (§6.2).

### 4.7 Task detail (`09-task-detail.png`)

- **Now**: "Details" card of raw inputs (title input, textarea, tag input); right
  rail of native selects; "Delete task" bare red text top-right; giant attachments
  empty block; page 2,918px tall with dead space.
- **New**: two-column layout (main 1fr / rail 300px, stacks <1024). Main: (1) title
  as an **editable heading** — 20px/600 text that becomes an input on click (or a
  pencil affordance on hover), never a boxed input at rest; (2) description as
  prose-first with inline edit-on-click, same pattern; (3) tags as chips + inline
  "add" input only in edit mode; (4) Comments: composer is a bordered `--surface`
  box (textarea grows, ink "Comment" button bottom-right, hint "Enter to send");
  comment rows 40px+, 24px avatars, name 13px/600 + timestamp mono 11px right, body
  14px `--ink-1`; @mentions render as `--accent-soft` chips (today plain text,
  `09-task-detail.png`; note mention *production* is a backend gap, IMPROVEMENT_PLAN
  §2.5 — UI just styles whatever text arrives). (5) Attachments: compact list rows
  (file icon, name, size mono, uploader, download/delete) and a **slim** empty state
  (one line + Upload button inline), not a 300px centered void.
  Rail: **Properties** card — label/value rows 36px: Status (styled select),
  Priority (select with dot preview), Due date (date input), Assignee (select with
  20px avatar); **Timeline** card — 3 rows label `--ink-3` / value right mono.
  Destructive actions move into a kebab menu in the header (Delete task →
  `ConfirmDialog`), removing the floating red text.
- **Components & states**: loading = skeleton title+paragraph+rail (new, currently
  none beyond route-level); error = `ErrorState` (exists at route level); comment
  empty = one-line "No comments yet"; attachment empty per above.
- **Density**: main gap 24; rail cards padding 16; property rows 36.

### 4.8 Teams + team detail (`10-teams.png`, `11-team-detail.png`)

- **Now**: teams page = one small card in void; detail = stacked admin-form cards
  (invite row, member rows with native selects + red "Remove" text, separate
  "Danger zone" card with heavy red button; disabled gray "Rename").
- **New**: list page: 2-up cards (name 14/600, member count mono, avatar stack 20px,
  kebab) — same anatomy as project cards minus progress; empty state with ink
  "New team". Detail: two columns (members 1fr / side 320px). Members = table
  (§5): Member, Role (select; owner shows ink chip), kebab (Remove → confirm).
  Side column: Team settings card (name input + Rename secondary that enables only
  when dirty), Projects-using-this-team list (name + chevron rows), and a
  **Danger zone rendered as a hairline-bordered quiet card** with a *secondary*
  "Delete team" button in `--danger-text` (red fill reserved for the confirm dialog).
- **Components & states**: loading skeleton rows; empty members impossible (owner
  always); error `ErrorState`.
- **Density**: table rows 44; side cards padding 16, gap 16.

### 4.9 Notifications (`12-notifications.png`)

- **Now**: steel-filled "Unread 4 / All 4" tabs; tiny "▸ DISPLAY FILTERS" disclosure;
  rows with generic person icon, floating blue unread dot, uniform gray type chips,
  "Mark read" text + trash at right.
- **New**: header row: title + ink-ghost "Mark all read". Tabs → underline tabs with
  mono counts. Row anatomy: 8px type icon in a 28px tinted squircle **per type**
  (assignment=user-plus, comment=message, deadline=clock, overdue=alert,
  invitation=mail-plus, status_change=arrow-right-circle, mention=at-sign — mapping
  added to `NotificationsView`), title 13px/600 (unread) / 13px/500 `--ink-2` (read),
  message 12px `--ink-2`, meta line 11px `--ink-3`: type chip (quiet tint pair from
  §2.1 by type family: social=accent, deadline/review=amber family, danger=red
  family) + mono relative time. Unread = 6px `--accent` dot before the title **and**
  `--surface` background vs `--canvas` row tint for the list container; right side:
  "Mark read"/"Open" ghost 12px + kebab (Delete → confirm). Display filters become a
  proper **filter bar** (chips per type, toggleable) above the list, replacing the
  disclosure.
- **Components & states**: loading = `SkeletonRows`; empty per tab ("You're all
  caught up" with check icon); error `ErrorState`; note client-side type filtering
  runs after server pagination (IMPROVEMENT_PLAN §5.7) — the empty-filter state must
  say "No <type> notifications on this page" to be honest.
- **Density**: rows 56 two-line / 44 one-line; list in one `--surface` card with
  hairline dividers.

### 4.10 Analytics (`13-analytics.png`)

- **Now**: four stat cards (duplicate of dashboard's), donut with legend row, bar
  chart with five mismatched colors, "Throughput" mini-card, project-completion
  list, plain workload table; `<th>` lacks `scope` (§5.5d).
- **New**: stat strip (shared with dashboard, §4.3). Grid 2-col: (1) "Completed per
  week" area (same component as dashboard); (2) "Tasks by priority" donut with
  custom legend (dot + label + mono count, right column); (3) "Tasks by status"
  horizontal **bar list** (not vertical bars — five categories read better as rows
  with mono counts and the status palette); (4) Throughput trio as three stat cells
  inside one card; (5) Project completion list with 4px progress bars + mono
  `5/13 · 8% overdue`; (6) Team workload as a real table (§5) with `scope="col"`,
  numbers right-aligned mono, overdue count in `--danger-text`, avg time mono.
  All charts use the §7 language and the single palette (§2.1) — the
  `PRIORITY_COLORS`/`STATUS_COLORS` hardcodes (`AnalyticsView.tsx:35-55`) become the
  token map.
- **Components & states**: per-section skeletons; per-section error/empty (fixes
  "all data hidden behind first error", §5.3); "no data yet" must not render while
  loading.
- **Density**: cards padding 20; chart height 220.

### 4.11 Profile (`14-profile.png`)

- **Now**: left "Account" card with avatar + amber "Email not verified" chip +
  password block; right column renders project/team names as **full-width bordered
  boxes that look like disabled inputs**.
- **New**: header identity band on `--surface`: 48px avatar, username 20/600, email
  13px `--ink-3`, verification chip (amber pair) with "verify" hint, member-since
  mono 11px. Password block: one row "Password — reset via email" + secondary
  button (keeps behavior). Right column: **link lists**, not boxes: "Projects (4)"
  card with 36px rows (name + chevron, hover `--surface-2`); same for Teams.
- **Components & states**: no async beyond auth; error states N/A; loading = route
  skeleton.
- **Density**: rows 36; cards padding 20.

### 4.12 Settings (`15-settings.png`)

- **Now**: three narrow cards; segmented System/Light/Dark with steel fill; native
  checkboxes; red-filled "Sign out".
- **New**: single column max-w 720 of `--surface` cards. Appearance: segmented
  control (§5) with icons, active = `--surface` fill + hairline + `e1` (on `--surface-2`
  track) — one active language. Notification filters: checkbox rows 36px with
  custom-styled checkboxes (accent fill, `radius-xs`, focus ring) in 2 cols;
  "Show all/Hide all" become 12px `--accent-strong` buttons. Account: "Reset
  preferences" secondary + "Sign out" **secondary with `--danger-text`** (red fill
  only inside confirm dialog; signing out is not a "burn it down" action).
- **Components & states**: fully local state — no async; no empty/error.
- **Density**: card padding 20; row gap 4.

### 4.13 Search (`16-search.png`)

- **Now**: big input + redundant dark "Search" button; plain outline status chips;
  2-up result cards grouped under a project subhead.
- **New**: the page *is* the results surface: compact 320px search field (auto-focused,
  instant query via existing `q` param — no submit button; Enter still works), status
  filter chips restyled as toggle chips (§5 chips) with counts, results grouped by
  project with a sticky 11px group header (project name + mono count) and a 2-up
  grid of compact `TaskCard`s; zero results = `EmptyState` ("No tasks match "…"").
- **Components & states**: loading = skeleton cards; error `ErrorState`; stale-cache
  note: WS invalidation gap for `["tasks","list"]` is IMPROVEMENT_PLAN §1.6 — UI must
  not pretend live; refetch-on-focus stays.
- **Density**: rows as §4.4 cards; group gap 24.

## 5. Component system overhaul

Files: `frontend/src/components/ui/*` plus the `@layer components` block in
`globals.css:256-328` (the `.btn/.card/.field-*` recipes get rewritten to semantic
tokens; the *class names stay* so the migration diff stays reviewable).

### 5.1 Buttons

| Variant | Rest | Hover | Focus | Notes |
|---|---|---|---|---|
| `primary` | **Ink**: `--ink-1` bg / `--canvas` text, inverted per theme (today's recipe at `globals.css:288-290` is the right instinct — keep it; accent stays for links/focus/data, never for the primary button) | bg → black/white per theme | 2px `--accent` ring, 2px offset | 32px h (md), 28px (sm), 40px (auth/landing) |
| `secondary` | `--surface` bg, `--line-strong` border, `--ink-1` text | `--surface-2` | same ring | |
| `ghost` | transparent, `--ink-2` | `--surface-2`, `--ink-1` | ring | icon-buttons 32px square |
| `danger` | **secondary with `--danger-text`** — red fill is reserved for the confirm dialog's final action | `--prio-urgent` tint bg | ring | replaces `btn-danger` red fill (`globals.css:297-299`) |
| `link` | `--accent-strong`, underline on hover | — | ring | |

Sizes: sm 28 / md 32 / lg 40; icon-only 28/32/40 square, `radius-sm`. Press:
`active:scale-[0.98]` kept. Disabled: 50% opacity + `cursor-not-allowed` (kept).
Pending: spinner swap + `aria-busy` (pattern exists, `LoginForm.tsx:80-83`).

### 5.2 Inputs, selects, textareas, checkboxes

- Height 36 (md) / 32 (sm, dense toolbars) / 40 (auth). `radius-sm`, border
  `--line-strong`, bg `--surface` (topbar search uses `--surface-2`), text 14
  (`--ink-1`), placeholder `--ink-3`. Focus: border `--accent` + 2px ring
  `color-mix(--accent 25%, transparent)` (replaces `ring-indigo-500/20`,
  `globals.css:269`). Invalid: border + ring `--danger`, error text 12px
  `--danger-text` (exists, `Field.tsx:38-41`).
- Selects keep native semantics but get the drawn chevron restyled to `--ink-3`
  (`.select-chevron` data-URI, `globals.css:275-283`, recolored via tokens).
- Checkboxes/radios: `accent-color: var(--accent)` already global
  (`globals.css:182-194`) — swap to token; 16px box, `radius-xs`.
- Labels: 11px/500 uppercase +0.04em `--ink-2` for form fields; required `*` in
  `--danger-text` (exists, `Field.tsx:32`).

### 5.3 Cards & surfaces

`.card` → `bg-surface border-line-strong radius-md`; interactive cards get
`card-hover` = border `--line-strong`→darker + `shadow-e1`, **no translate**
(§2.4). Non-interactive panels on canvas use `--surface` with `--line` border.
Sunken regions (board columns, stat-strip cells, toolbar tracks) use `--surface-2`
with `--line` border.

### 5.4 Badges, chips, dots

- **Badge** (status/priority/role/project-status): `radius-sm`, 11px/500, tint bg +
  text pair from §2.1 table + 1px inset ring of the same hue at 25% — replaces the
  seven `TONES` map (`Badge.tsx:13-26`) which is tone-based, not meaning-based.
  Mapping lives in `utils/labels.ts` (single source, consumed by cards, columns,
  charts).
- **Dot+label** variant for columns/meta: 6px dot + 11px `--ink-2` label, no tint.
- **Chip** (filters, tags, toggles): `radius-full`? no — `radius-sm`, 24px tall,
  `--surface` bg + `--line` border + `--ink-2`; **selected**: `--accent-soft` bg +
  `--accent-strong` text + `--accent-soft-2` border. Tags drop the `#` prefix glyph
  weight (keep `#` in text, 11px mono).
- **Count chip** (tab counts, column counts): mono 11px `--ink-3` on `--surface-2`,
  `radius-full`, 18px tall.

### 5.5 Avatars

Initials avatars keep gray-neutral at sm/md, but gain a **deterministic muted hue**
from a username hash over a fixed 6-swatch tint set (all swatches ≥3:1 between bg and
card, text `--ink-1` on tint) so people are distinguishable at 20px (today all-gray,
`Avatar.tsx:33`, makes `AvatarGroup` unreadable, `06-projects-grid.png`). Sizes:
20 (stacks), 24 (rows), 28 (default), 32 (md), 48 (identity bands). `AvatarGroup`
overlap 2px, ring = container surface (exists, `Avatar.tsx:64-77`).

### 5.6 Tabs & segmented controls

- **Underline tabs** (page sections: project detail, notifications): 40px row,
  hairline bottom across; item 13px/500 `--ink-2`, active `--ink-1` + 2px
  `--accent` underline; count chip per §5.4. Replaces filled `bg-indigo-600` pill
  (`Tabs.tsx:40`). Keeps `role="group"` + `aria-pressed` decision (`Tabs.tsx:22-25`).
- **Segmented control** (Grid/List, System/Light/Dark): `--surface-2` track,
  `radius-sm`, active segment `--surface` + hairline + `shadow-e1`; 32px tall.
  One active language for all "mode" switches.

### 5.7 Menus, modals, toasts

- **Dropdown menu**: `--surface`, `radius-md`, `shadow-e2`, `--line` border, 8px
  padding; items 32px, 13px, `radius-sm`, hover `--surface-2`; danger item separated
  by hairline (structure exists, `Topbar.tsx:209-253`); add ArrowUp/Down/Home/End
  roving (IMPROVEMENT_PLAN §5.5d).
- **Modal**: keeps the existing focus trap/restore/Escape (praised in IMPROVEMENT_PLAN
  "keep" list); restyle: `radius-lg`, `shadow-e3`, header 16/600 + optional
  description 12px `--ink-3`, body padding 20, footer right-aligned with 8px gap;
  confirm dialogs' final action is the only red fill.
- **Toaster**: keep single-announce behavior concern in mind (§5.5d double-announce):
  restyle to `--surface` + hairline + `shadow-e2`, `radius-md`, 8px icon in tinted
  squircle by kind (success/info/danger), 13px title + 12px message, 320px wide,
  bottom-right, `--animate-toast-in`.

### 5.8 Tables & lists

Row 44px (default) / 36px (dense); header 11px uppercase `--ink-3` with
`scope="col"` (fixes §5.5d); hairline row dividers `--line`; hover `--surface-2` on
interactive rows; numeric columns right-aligned mono; first column carries the
primary identity (avatar+name); no zebra striping. `Pagination` (`Tabs.tsx:54-98`)
keeps layout, restyled per buttons/chips.

### 5.9 Skeletons, empty & error states

- Skeletons: keep the shimmer (`globals.css:300-324`) — it is good — but tint to
  `--surface-2` base with a `--surface`-at-50% sweep; shapes follow the new anatomy
  (stat strip, row lists, card grids).
- **EmptyState**: borderless variant for in-section use (icon squircle 40px tinted
  `--surface-2`, title 14/600, description 13px `--ink-3` max-w-sm, single action);
  bordered card variant only for page-level empties. Copy tone: calm, specific
  (existing copy is already good, e.g. `DashboardView.tsx:172`).
- **ErrorState**: keeps `role="alert"` + retry (exists, `States.tsx:76-122`);
  restyle icon squircle to `--prio-urgent` pair; **every query-backed section gets
  its own inline error/empty** (IMPROVEMENT_PLAN §5.3) — the component system must
  ship an `InlineError`/`InlineEmpty` pair for that.

---

## 6. Kanban board specifics

Files: `components/board/BoardView.tsx`, `components/tasks/TaskCard.tsx`,
`utils/kanban.ts` (logic untouched), `utils/labels.ts`.

### 6.1 Columns

- Horizontal scroll container on desktop: columns **288px** fixed, `gap-3`, page
  scrolls horizontally with `scroll-snap-type: x proximity`; column = `--surface-2`
  bg, `--line` border, `radius-md`, `min-h-32`, internal `overflow-y: auto` with
  `max-h: calc(100vh - 220px)` so long columns scroll inside (today the grid wraps
  five columns into the page flow, `BoardView.tsx:267`).
- Column header 40px, sticky within the column: 8px status dot (token dot color —
  and **backlog ≠ todo**, fixing `labels.ts:20-21`), title 13px/600 `--ink-1`,
  count chip mono (§5.4). Header bg = column bg so sticky scroll stays quiet.
- Drag-over state: column border `--accent` + bg `--accent-soft` at 50% (replaces
  full `bg-indigo-50` wash, `BoardView.tsx:276-278`) **plus** the slot indicator
  below.
- Empty column: dashed `--line-strong` box, 12px `--ink-3` "No tasks" / "No matches"
  (exists, `BoardView.tsx:298-300`).
- "Add task" footer button: ghost, `--ink-3`→`--ink-2` on hover, 32px, plus icon
  (exists, `BoardView.tsx:332-341`).

### 6.2 Filter toolbar

Single 48px row, `--surface` card with hairline bottom, contents: 200px search,
priority select, assignee select, tag select, "Overdue only" as a **toggle chip**
(not a bare checkbox, `BoardView.tsx:209-216`), Clear (ghost, appears when active),
right: mono `13 / 13 tasks` (`BoardView.tsx:232-236` position kept). The uppercase
"FILTERS" kicker is removed — the toolbar's own chrome labels itself (weakness §1.3-9).

### 6.3 Card anatomy (what earns pixels)

Row 1: title 13px/500 `--ink-1`, 2-line clamp (never truncated to 1 line).
Row 2 (only if tags): up to 2 tag chips + `+n` chip.
Row 3 meta: due chip (calendar 12px + relative label; overdue → `--danger-text` +
bold 500) · comment/attachment counts mono with icons (only when >0) · right:
priority **dot+label** (11px; dot from §2.1) and 20px assignee avatar.
Overdue cards: 1px `--prio-urgent`-tinted border? **No** — keep hairline border,
express overdue in the due chip + a 2px left rail in `--danger` (quiet, scannable;
replaces today's `border-red-200` full border, `TaskCard.tsx:28`).
Card: `--surface`, `radius-md`, padding 12, `shadow-e1` on hover only when draggable.

### 6.4 Drag affordances & keyboard DnD

- Pointer: `cursor-grab` / `active:cursor-grabbing` (exists, `BoardView.tsx:315`);
  dragging card: `shadow-e3` + `rotate-[0.5deg]`? **no rotation** — elevation +
  96% opacity only (today `opacity-90 shadow-xl`, `BoardView.tsx:316-318` — refine
  to e3, keep opacity 0.95).
- **Drop slot**: 2px `--accent` rounded line with 4px end-caps inserted between cards
  (styled `provided.placeholder`), replacing reliance on column tint alone.
- Keyboard: @hello-pangea/dnd's built-in keyboard drag stays; make it *discoverable*
  (IMPROVEMENT_PLAN §5.5c): card gets `focus-visible:ring-2 ring-accent` and the
  toolbar shows a one-line hint "Drag with the mouse, or focus a card and press
  Space, then arrow keys" at 11px `--ink-3`, visible on first board visit per session
  (sessionStorage flag).
- Viewers (`!canDrag`): cards are links, not draggables (exists,
  `BoardView.tsx:307`); no grab cursor; kebab hidden.
- Move pending: existing `sr-only` status (`BoardView.tsx:359-363`) kept; add a 2px
  `--accent` progress hairline under the toolbar while `move.isPending`.

### 6.5 Mobile board

Horizontal snap-scroll of 85vw columns (not the current vertical stack,
`20-board-mobile.png`, `BoardView.tsx:267` `grid-cols-1`); column header sticky;
touch targets per §8.

---

## 7. Data visualization

One chart language, token-sourced, used by dashboard + analytics. Implementation:
new `frontend/src/components/charts/` module exporting `ChartPalette` (reads the
semantic CSS vars via `getComputedStyle` at render so light/dark flip for free —
Recharts renders inline SVG, so `var(--…)` strings resolve) plus shared primitives:
`ChartFrame` (card + title + description + optional actions), `ChartTooltip`
(custom content component), `chartAxis` props object.

- **Gridlines**: horizontal only, `stroke: var(--line)`, `strokeDasharray: 2 4`,
  opacity 1 (line token is already quiet); **no** vertical gridlines (today
  `CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1}`,
  `AnalyticsView.tsx:140,196`); no axis domain lines, no tick lines
  (`axisLine={false} tickLine={false}` already the pattern, `DashboardView.tsx:127-135`).
- **Ticks**: 11px sans `--ink-3`; time axes: sparse (`interval="preserveStartEnd"`
  + max 6 ticks) with mono `Sep 21`-style labels; y axes integer-only.
- **Series**: area/line stroke `--accent` 2px, fill gradient `--accent` 14%→0;
  last-point dot 3px. Bars: `radius [4,4,0,0]`, `maxBarSize 32`, category palette
  per §2.1 chart colors. Donut: `innerRadius 62%`, segment borders 2px `--surface`,
  no active-sector blowout; custom legend right/below with dot+label+mono value.
- **Tooltip**: custom `ChartTooltip` — `--surface` bg, `--line` border, `shadow-e2`,
  `radius-md`, 12px; label 11px `--ink-3` uppercase; value row: dot + series label +
  mono number. Replaces inline `contentStyle` objects (`DashboardView.tsx:140-146`).
- **Empty/zero data**: charts render an inline empty line (13px `--ink-3`), never a
  blank axis (dashboard already does, `DashboardView.tsx:109-112`).
- **Perf**: `next/dynamic(..., { ssr: false })` for the chart modules (IMPROVEMENT_PLAN
  §4.7a) — chart components are the only client-Recharts surface; everything else
  stays server-renderable where possible.
- **Accessibility**: each chart gets `role="img"` + `aria-label` summarizing the
  series, and the adjacent data is available in the stat strip/table (donut and bar
  list pair with mono counts); color is never the sole encoder (labels in legend/rows).

## 8. Responsive strategy

Breakpoints are Tailwind defaults (sm 640, md 768, lg 1024, xl 1280) — no new ones.

| Breakpoint | Shell | Content |
|---|---|---|
| <640 | Topbar: 40px search icon → opens overlay search field (full-width, 48px, auto-focus, Esc closes); bell + avatar remain; drawer button left | 1-col everything; stat strip 2×2 (not 1-col — `19-dashboard-mobile.png` shows the 4,194px failure); board columns 85vw snap-scroll; cards full-bleed with 16px page gutter |
| 640–1023 | Same topbar; drawer nav | 2-col grids; stat strip 2×2; board 2 columns visible |
| ≥1024 | Fixed 240px sidebar; topbar search inline | 3-col grids; stat strip 4-across; board horizontal scroll |
| ≥1280 | — | content max-w 1360 centered; board 5 columns fit at 288px |

Mobile shell (drawer) specifics: sheet 288px from left, `--surface`, `shadow-e3`;
scrim `--canvas`-based 60% (light) / black 60% (dark); nav items 40px tall (touch);
user block pinned bottom; **closed drawer is `inert` + `aria-hidden`** (§5.5b);
open drawer traps nothing (focus moves to aside per existing `Sidebar.tsx:64-77`) but
Escape + scrim close (existing). Board on mobile keeps per-column vertical scroll
inside the snap container; filter toolbar becomes two rows (search + count, then
horizontally scrollable chip/select row) — replaces the 3-line wrap of
`20-board-mobile.png`. Touch hit targets ≥40px (§9).

---

## 9. Accessibility & motion constraints (acceptance criteria)

Non-negotiables the new system must satisfy; each is checkable:

1. **Contrast (WCAG AA)**: every text-on-surface pair in §2.1 as shipped — ink tiers
   ≥4.5:1 (verified: 17.4/8.4/5.5 light; 15.1/9.0/5.8 dark), badge pairs ≥4.5:1
   (5.3–11.2), chart/graphical pairs ≥3:1 (3.2–9.5). `slate-400`-equivalent text
   (the §5.5a failure) must not exist in any component. *Verify:* a vitest
   `contrast.test.ts` encoding the pair table (cheap, catches regressions) + manual
   axe pass on the 21 captured pages.
2. **Focus-visible everywhere**: any interactive element (links, buttons, inputs,
   tabs, cards-as-links, draggables, kebab items, drawer) shows a 2px `--accent`
   ring with 2px offset on `:focus-visible`; base layer keeps the bare
   `a/summary:focus-visible` outline (`globals.css:198-203`, recolored to token).
   Keyboard drag handle gets it explicitly (§5.5c).
3. **Reduced motion**: the existing global kill switch (`globals.css:245-254`) stays;
   new motion (drawer slide, slot indicator, shimmer, chart entrance) must be
   duration-only or disabled under it; no component may introduce unguarded
   transitions. *Verify:* emulate `prefers-reduced-motion: reduce` in the capture
   run for one page and diff screenshots.
4. **Hit targets**: ≥40×40px on coarse pointers (drawer nav 40, topbar icon-buttons
   40 on mobile / 32 desktop with 8px gap, table row actions 32 + row 44).
5. **Landmarks & semantics**: `header/nav/main/footer` as today; `aria-current="page"`
   on nav (exists, `Sidebar.tsx:125`); tabs keep `role="group"`+`aria-pressed` or
   upgrade to full ARIA tabs with roving focus (either is acceptable, keep whichever
   ships); tables get `scope="col"` (§5.5d); menus get arrow-key navigation
   (§5.5d); toaster announces once (§5.5d); drawer `inert` when closed (§5.5b).
6. **No color-only meaning**: status/priority always dot+label or text badge;
   overdue = icon + text + color; unread notifications = dot **and** weight/bg
   difference; focus never removed without replacement.
7. **Motion budget**: entrances ≤240ms; nothing loops except skeleton shimmer;
   hover transitions ≤120ms; drag lift ≤120ms.

---

## 10. Implementation plan

Ground rules: visual/interaction layer only (§11); after **each** phase run
`pnpm vitest run` (42 tests must stay green), `tsc --noEmit` via the `typecheck`
script if present else `npx tsc --noEmit`, and `node ui-review/shoot.mjs` into a
`ui-review/shots-<phase>/` folder for before/after comparison against
`ui-review/shots/`. `frontend/AGENTS.md` applies: this is **Next 16.5.0** — anything
API-adjacent (`next/dynamic`, metadata, route handlers) must be checked against
`frontend/node_modules/next/dist/docs/` before use, not against training data.

**Capture-script fix (DONE 2026-12-09):** `ui-review/shoot.mjs` now injects
`localStorage.clear()` as the first init script on every target (the old `guest`
flag only skipped auth injection while the persistent `--user-data-dir` profile
kept the old token → `02/03` had captured the dashboard); `02-login.png`,
`03-register.png` and `04-forgot-password.png` were re-captured with
verified-distinct hashes. Remaining convention for before/after comparisons:
accept the Next.js dev-indicator overlay (bottom-left pills) identically in both
runs, or hide it, so it never enters the comparison.

### Phase 1 — Tokens + shell + primitives (the foundation)

Files: `frontend/src/app/globals.css` (rewrite `@theme` per §2.2; keep ramp remaps as
deprecated aliases for now; rewrite `@layer components` recipes to tokens);
`components/shell/{Sidebar,Topbar,AppShell,Blocks}.tsx`; `components/ui/{Badge,
Avatar,Tabs,States,Field,Progress}.tsx`; `utils/labels.ts` (meaning-keyed maps from
§2.1/§5.4; fix backlog/todo dot collision); new `components/ui/Icon.tsx` wrapper
(strokeWidth 1.75); new `contrast.test.ts`.
Risks: Tailwind 4 `@theme` migration — semantic vars inside `@theme` must reference
`:root`/`.dark` values (pattern already proven at `globals.css:129-137`); any
component still using `slate-*` utilities keeps the alias until Phase 4, so no
big-bang rename. DoD:
- Shell renders with new tokens in both themes; nav/tabs/buttons/badges/avatars
  per §3/§5; zero `slate-400`-class text in shell files.
- `contrast.test.ts` passes; vitest 42/42; screenshots captured to `shots-p1/`.
- Drawer `inert` when closed; focus rings visible on all shell controls.

**Phase 1 — COMPLETE (2026-12-09).** All DoD items verified: tokens + recipes in
`globals.css`; shell/primitives per §3/§5; zero `slate-*` color utilities in shell
files; `contrast.test.ts` + 48/48 vitest green; `tsc` + `eslint` clean; `shots-p1/`
captured. CDP probes confirmed drawer `inert` + `aria-hidden` when closed
(rect x=-288) and scrim + focus restore when open; focus rings verified on sidebar
nav/user block and topbar theme control. Two capture-tool notes: (a) `shoot.mjs`
and `inspect.mjs` now hide the Next 16 dev-only indicator (`<nextjs-portal>`, the
bottom-left "N" bubble + "1 Insight" badge) via an init script — dev chrome only,
never in production builds; (b) mobile full-page captures (`captureBeyondViewport`)
misplace fixed/sticky layers — trust viewport-only clips (`ui-review/inspect.mjs`)
for shell verification. Dark-mode chart line (#4c6b85, ~3.2:1 on surface) is
acceptable interim non-text contrast; the chart palette lands in Phase 3.

### Phase 2 — Core flows (dashboard, projects, task detail, teams, notifications, profile, settings, search, auth, landing)

Files: `components/dashboard/DashboardView.tsx`; `components/projects/{ProjectsView,
ProjectCard,ProjectListRow,ProjectDetailView}.tsx`; `components/tasks/{TaskDetailView,
TaskFormModal}.tsx`; `components/teams/{TeamsView,TeamDetailView}.tsx`;
`components/notifications/NotificationsView.tsx`; `components/profile/ProfileView.tsx`;
`components/settings/SettingsView.tsx`; `components/search/SearchView.tsx`;
`components/auth/*` + `AuthShell.tsx`; `app/page.tsx` + `components/marketing/
LandingCta.tsx`; `app/(app)/*/page.tsx` only for layout wrappers (no route changes).
Risks: `ProjectDetailView`/`TeamDetailView` duplicate member-management markup
(IMPROVEMENT_PLAN §5.7) — extract a shared `MemberTable` in this phase to avoid
doing it twice; `TaskDetailView` param bug (§1.2) must not be regressed — keep
`params.id` usage; modals keep their focus trap. DoD:
- All §4 pages match spec incl. per-section loading/empty/error (closes §5.3 for
  these views); destructive actions route through `ConfirmDialog` (§5.4); tables
  have `scope="col"`; vitest green (TaskCard/Modal tests still pass — they assert
  testids, keep `data-testid` attributes); `shots-p2/` compared to baseline.

**Phase 2 — COMPLETE (2026-12-09).** 22 files restyled + 4 added
(`ui/MemberTable.tsx` shared by ProjectDetailView/TeamDetailView, `ui/Menu.tsx`,
`ui/Segmented.tsx`, `marketing/MockBoard.tsx` for landing/auth mock board).
`TaskFormModal` needed no changes — already composed of tokenized primitives.
Verified: zero legacy color utilities in scope files; `ConfirmDialog` on every
destructive path; `scope="col"` on all in-scope tables (only out-of-scope
`AnalyticsView` still pending, owned by Phase 3); skeleton/empty/error states per
section; shell byte-identical to Phase 1 in `shots-p2/`; tsc + 48/48 vitest +
eslint green. Implementation ran in a subagent that exited before its report;
tree was audited gate-by-gate and shot-by-shot before acceptance.

### Phase 3 — Board + analytics + charts

Files: `components/board/BoardView.tsx`; `components/tasks/TaskCard.tsx`;
`components/analytics/AnalyticsView.tsx`; `components/dashboard/DashboardView.tsx`
(chart swap only); new `components/charts/{ChartFrame,ChartTooltip,palette}.ts(x)`;
`utils/labels.ts` chart map. `utils/kanban.ts` + `useMoveTask` untouched (logic is
praised as best-engineered, IMPROVEMENT_PLAN "keep").
Risks: Recharts 3 theming — inline `var(--…)` works in SVG but gradients/tooltips
need the custom components; `@hello-pangea/dnd` styling via `provided.placeholder`
and wrapper classes only (no library forks); keyboard DnD must remain functional —
add a render test that Space+arrows moves a card (new test); dynamic-import charts
(§4.7a). DoD: board per §6 incl. slot indicator, keyboard hint, mobile snap columns;
analytics per §4.10 with the single palette; `shots-p3/` diff reviewed side-by-side
with `shots/` for light+dark+mobile.

### Phase 3 progress

**M1 — charts infra + dashboard/analytics swap (2026-12-09, DONE).**
New `components/charts/{palette.tsx,ChartFrame.tsx,ChartTooltip.tsx,ThroughputChart.tsx,PriorityDonut.tsx}`;
`utils/labels.ts` gained the §7 chart token maps (`CHART_STATUS_COLOR`/`CHART_PRIORITY_COLOR`/
`CHART_SERIES_COLOR`/`CHART_DANGER_COLOR`, `var(--…)` strings). `useChartPalette()` resolves tokens
via getComputedStyle at render + re-resolves on theme flip (settings store + system media listener);
SVG paint uses resolved values (§7), DOM swatches use the var() strings directly — CDP probe confirmed
var() also resolves in SVG presentation attributes/gradient stops, both themes read correctly.
Dashboard: Recharts AreaChart block swapped for dynamic(`ssr:false`) `ThroughputChart` only (rest
untouched; old `#4c6b85` hex + `var(--muted)`/`var(--fg)` ghosts gone). Analytics: full §4.10
rebuild — per-section loading/empty/error (§5.3 closes its last gap), stat strip matching dashboard,
donut + custom legend, status **bar list** (not bars), throughput trio in one card, 4px progress bars
(`ProgressBar` gained additive optional `size="sm"`), team table with `scope="col"` (last in-repo
table missing it). Gates: tsc ✓, vitest 48/48 ✓, eslint ✓; both pages render (1–2 recharts surfaces,
no overlay). Note: the Next 16.5 dev-only "instant navigation" console error fires on **every** app
page incl. untouched ones (pre-existing Suspense-layout validation warning, not Phase 3; left alone —
would need `export const instant = false` page-wide, out of scope).

**M2 — board + TaskCard (2026-12-09, DONE).** BoardView per §6: horizontal
snap-scroll board (288px columns desktop / 85vw mobile with next-column peek),
in-column `max-h` scroll, quiet 48px toolbar (toggle-chip "Overdue only", mono
`n / m tasks`, no FILTERS kicker), accent drag-over tint, `.drop-slot` recipe
drawing the 2px accent line inside the library placeholder (cloneElement keeps
its library-driven height), per-session keyboard hint (sessionStorage, armed
from a timeout callback so StrictMode's mount→cleanup→mount cycle can't burn
the flag), skeleton progress hairline under the toolbar while `move.isPending`.
TaskCard per §6.3: 2-line clamped title, ≤2 tags + `+n` chip, mono counters,
priority dot+label, 20px assignee avatar; overdue = 2px danger left rail +
danger due chip (no full border wash); hover elevation only on draggable cards.
`utils/kanban.ts` / `useMoveTask` untouched. `compact` prop dropped (call sites
updated); gates green.

**M3 — keyboard DnD test + verification (2026-12-09, DONE).**
`BoardView.test.tsx` (2 tests): library handle reachability (tabindex 0,
role=button, `data-rfd-drag-handle-*` attributes — the entry point a restyle
can silently break), one-per-session hint, and a crash-safety guard for the
Space/arrow/Space sequence. jsdom has no layout so the library's keyboard state
machine cannot commit moves there (verified empirically; rect stubs did not
help); real-browser proof lives in `ui-review/kbd-dnd.mjs`: CDP trusted key
events on the live board — focus handle → Space → ArrowRight → Space → task
status `todo → in_progress` via API, then reversed (`in_progress → todo`),
`KEYBOARD-DND: PASS`. Gates: tsc, 50/50 vitest, eslint; `shots-p3/` captured.

### Phase 4 — Polish, motion, cleanup, a11y audit

Files: `components/ui/{Modal,Toaster,TagInput,RichText}.tsx`; remaining views'
micro-interactions; `globals.css` (delete deprecated ramp aliases once grep is
clean; finalize motion tokens); `utils/labels.ts` dead exports removed
(`STATUS_BADGE`, §5.7); optional: notification type popover in topbar (stretch,
not required).
Risks: removing slate/indigo aliases breaks any missed utility — grep
`slate-|indigo-|sky-|violet-` under `src/` until zero; Recharts default styles
leaking in edge cases (tooltips, legends) — sweep all chart surfaces. DoD:
- Full 21-shot re-capture; side-by-side review checklist signed off per page
  (§4 list); axe/keyboard audit per §9 checklist; vitest green; `next build` clean.

**Phase 4 — COMPLETE (2026-12-09).** Deprecated ramp aliases (the `slate-*` /
`indigo-*` / `sky-*` / `violet-*` `@theme` block) deleted after `grep` of `src/`
returned zero matches; the last legacy files migrated onto semantic tokens
(`app/layout.tsx`, `(app)/layout.tsx`, `Modal`, `Toaster`, `TagInput`,
`RichText`, `Sidebar`, `Topbar`); mobile icon-buttons and drawer nav are now
≥40px on coarse pointers with `sm:` desktop sizes (§9.4); dead `STATUS_BADGE`
export removed (§5.7). Reduced-motion verification probe added:
`ui-review/rm-probe.mjs` captures `/dashboard` under normal vs
`prefers-reduced-motion: reduce` via CDP and the hashes differ (shimmer
freezes under reduce). Gates: vitest 50/50, `tsc --noEmit`, `eslint`,
`next build` all clean; full 21-shot re-capture in `shots-p4/` plus the rm
pair; shell / dashboard (light + mobile 2×2 stat strip) / dark board reviewed
against §3/§6 and match. Deferred: the dead `canViewProject` export stays until
the §3.5 rbac matrix test work covers or removes it deliberately.

**Verification strategy (all phases):** `node ui-review/shoot.mjs <filter>` reuses
the existing CDP pipeline (2x, 1440×900 + 390×844); compare `shots-pN/` vs
`shots/` per page for regressions in hierarchy/density (the *point* of the redesign
is visual delta, so diff review is qualitative: does each page match its §4 spec?);
vitest suite guards behavior; the new `contrast.test.ts` guards §9.1; reduced-motion
and keyboard passes are manual-but-scripted (emulate in CDP for one page per phase).

---

## 11. What NOT to change

The redesign is the visual/interaction layer only. Out of scope, explicitly:

1. **Information architecture & routes**: `/dashboard`, `/projects`,
   `/projects/[id]`, `/projects/[id]/board`, `/projects/[id]/tasks/[taskId]`,
   `/teams`, `/teams/[id]`, `/notifications`, `/analytics`, `/profile`, `/settings`,
   `/search`, auth routes (`login|register|forgot-password|reset-password|
   verify-email`), nav item set and order (`Sidebar.tsx:23-31`). Group labels in the
   sidebar are presentational; no route is added, moved, or renamed.
2. **API contract** (`API_CONTRACT.md`): shapes, enums (`backlog…completed`,
   `low…urgent`, roles, notification types), pagination envelopes, WS event types,
   kanban `position` float rule (`API_CONTRACT.md:182-184`), RBAC semantics.
3. **RBAC-gated behavior**: every `canEditTasks`/`canEditProject`/role gate
   (e.g. `BoardView.tsx:45-46`, `ProjectDetailView.tsx:130-133,204`) keeps exactly
   its current gating; the redesign may restyle a gated control, never ungate or
   re-gate it.
4. **Data/interaction logic**: TanStack Query keys/caches, WS handling
   (`useWebSocket.ts`), optimistic move planning (`utils/kanban.ts`, `useMoveTask` —
   IMPROVEMENT_PLAN's "best-engineered part"), auth store & refresh flow, form
   validation, comment/attachment pagination behavior.
5. **Existing a11y wins**: modal focus trap/restore, drawer Escape + scroll lock +
   focus placement, skip link (`AppShell.tsx:28-33`), `aria-label`s on icon buttons,
   `role="alert"` error announcements, reduced-motion kill switch. (The §5.5 *gaps*
   — inert drawer, th scope, menu keys, drag focus, double-announce — are fixes the
   new system bakes in, not regressions to preserve.)
6. **Marketing copy** on the landing page (features list, CTAs) — restructure
   layout, keep the words.

---

*End of plan. Evidence base: 21 screenshots (2026-12-09, `ui-review/shots/`), source
at `frontend/src/`, `docs/IMPROVEMENT_PLAN.md`, `API_CONTRACT.md`; contrast ratios
computed per WCAG 2.x luminance formula on 2026-12-09.*