# Basalt web dashboard — source-code catalog

> Research catalog for llama-lens. Date: 2026-12-22.
> Source: `github.com/jesdga95/basalt` @ `2556a56532187dcd1abd70345416141f64ed51ce` (main, v0.10.0 — `CMakeLists.txt` L13: `project(basalt VERSION 0.10.0 ...)`).
> Method: full clone + read of `serve/web/` (the shipped dashboard), `serve/util/ui_state.py` (state publisher), `docs/console.md`, `docs/metrics.md`, `docs/running.md` §"The stats page", and the README screenshot `docs/img/frontend.webp`.
> Complements `docs/research-basalt-dashboard.md` (live HTTP inspection of `http://rtx:8080/`). This document is the **design/presentation catalog from source**; the live doc is the **runtime behavior record**.
> All permalinks use the SHA above.

The repo is **accessible and rich** — not empty. The dashboard is a zero-dependency vanilla-JS app (~11.5k lines total in `serve/web/`), served by the Python server at the root URL of its HTTP port.

---

## 0. Repo structure & stack (evidence)

```
serve/web/
  index.html          136 L  — the whole page: topbar slot, Console view, Requests view, two footers
  app.css             942 L  — the entire design system (one file, no preprocessor)
  rtl.css              65 L  — Arabic RTL mirror rules
  app.js              864 L  — Console view: hero, expert map, tabs, hardware, logs, pricing, screensaver
  console-kit.js      108 L  — stateless helpers: formatters, SVG chart builders, heat scale
  console-panes.js    242 L  — Slots cards/rows, Requests table, Stats chart builders
  monitor.js          349 L  — Requests page (/api-monitor): list + transcript reader
  topbar.js           357 L  — top bar, model control, menus, the shared stream() helper
  shell.js             59 L  — view router (pushState), one state stream for the whole shell
  chat.js             763 L  — chat drawer + Salty assistant UI
  bench.js            186 L  — in-browser benchmark (4 fixed fixtures)
  share.js            297 L  — 1200×630 share-card PNG generator (canvas terrain)
  lock.js              71 L  — API-key lock screen
  logs.js              18 L  — SSE frame parser (fetch+ReadableStream, not EventSource)
  marked.js            92 L  — markdown renderer (chat only)
  i18n.js              96 L  — locale selection, BTI18N.t/apply/onChange
  i18n-{en,ar,es,fr,hu,it,ko,ru,tr,zh}.js  10 × 497 L — one dictionary per language
  fonts/geist-latin-wght.woff2, geist-mono-latin-wght.woff2 (+OFL.txt)
  mark.svg, favicon.svg, favicon-32.png, apple-touch-icon.png
  salty.png, salty-card-{focus,hex,orbs,overcharge,rune,wave}.webp  — Salty trading-card art
```

- **No framework, no bundler, no package.json.** 12 `<script defer>` tags + 11 synchronous i18n scripts (10 locale dictionaries + `i18n.js`) + 2 stylesheets in [index.html L15-L37](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/index.html#L15-L37). The only vendored library is `marked.js` (chat markdown).
- **No chart library.** Every chart is hand-rolled SVG (`polyline`/`polygon` in a `viewBox="0 0 100 100"` box with `preserveAspectRatio="none"` and `vector-effect="non-scaling-stroke"`) or `<canvas>` (expert-map heat, screensaver, share card, lock terrain). See [console-kit.js L36-L60](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-kit.js#L36-L60).
- **Fonts: Geist + Geist Mono**, variable weight 100–900, self-hosted woff2, preloaded: [index.html L11-L12](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/index.html#L11-L12), [app.css L1-L2](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L1-L2).
- Server side: Python `serve/` (BaseHTTP), state publisher in [serve/util/ui_state.py](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/util/ui_state.py).
- Docs: [docs/console.md](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/console.md) (top bar, chat, Salty, Bench, Share, pricing, Requests page), [docs/running.md §The stats page](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/running.md#L158-L198), [docs/metrics.md](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/metrics.md) (Prometheus).

---

## 1. Page layout & navigation

**One HTML page, two views, client-side routing.** [shell.js L9](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/shell.js#L9):

```js
const VIEWS = { console: { path: "./", title: () => "Basalt" }, requests: { path: "api-monitor", title: () => BTI18N.t("static.monitor.basaltRequests") } };
```

`/` is the **Console**, `/api-monitor` is the **Requests** page; the server returns the same HTML for both, `history.pushState` + `popstate` switch without reload, so the top bar, chat drawer, Share and Bench "are made once and keep their state" ([shell.js L1-L7](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/shell.js#L1-L7)). Each view registers as `BTViews[name] = { start, stop, state?, unlocked? }`; `start()` runs when shown, `stop()` when hidden — "its polling, streams, timers and key handlers live between the two."

### Vertical structure (Console)

```
┌ header.top (60px, blurred rgba(9,11,13,.97)) ─────────────────────────────┐
│ mark.svg + "Basalt" wordmark │ v0.10.0 pill │ model control ▾ │           │
│ Console · Requests (n) · Chat │ Share │ ⋯                                  │
├ main#view-console ────────────────────────────────────────────────────────┤
│ section.hero  (3 columns, subgrid-aligned rows)                           │
│   DECODE (big number + 60s chart) │ PREFILL (big number + 60s chart)      │
│   │ EXPERTS (tier legend + hex map)                                       │
│ section.panel (fixed height clamp(360px, 40vh, 520px))                    │
│   nav.tabs: Requests│Stats│Slots│Hardware│Logs  + log filter + jump       │
│   .body: one visible pane (#p-req #p-stats #p-slots #p-hw #p-logs)        │
├ footer.tail (36px) ───────────────────────────────────────────────────────┤
│ [ticker: newest log line → opens Logs] [totals → pricing] [♥ support]     │
└───────────────────────────────────────────────────────────────────────────┘
```

Markup: [index.html L41-L133](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/index.html#L41-L133). The hero is a CSS grid `minmax(0,1.2fr) minmax(0,1fr) minmax(380px,30%)` whose three columns share three rows via `grid-template-rows: subgrid` — "titles start level, the figure blocks end level, the charts and the map start level" ([app.css L190-L199](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L190-L199)).

### Top bar contents

[topbar.js markup() L242-L261](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L242-L261), left→right:

1. **Brand**: `mark.svg` + wordmark "Basalt" (700 22px, letter-spacing −.035em).
2. **Version pill** `v0.10.0`: hover/focus reveals the commit SHA in a floating tip; click copies `v0.10.0 (2b6848c5cb)` and shows "Copied" ([topbar.js L116-L124](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L116-L124)).
3. **Model control**: model name + status word in one button; status colors: `online` #9DAF55, `loading` warn, `offline` #C4566B; asleep renders as a "zzz" icon; ready turns the picker's border green ([app.css L88-L99](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L88-L99)). Its popover lists every configured model: name (click = copy), facts line (context `32k` · cards · vision/video icons), power icon (load/unload) and sleep icon (sleep/wake) per row; Unload/Sleep are disabled **with the reason** ("A request is running or queued") while the model serves ([topbar.js L208-L229](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L208-L229)).
4. **Nav**: `Console`, `Requests` with a live count of running requests (`.cnt`), `Chat` (opens the drawer).
5. **Share** button → menu: "Best this session" (share card) / "Bench".
6. **⋯ menu**: server address with copy button + language list (10 languages).

### Requests page layout

Master–detail: [index.html L90-L121](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/index.html#L90-L121) — left column `minmax(280px,360px)` (search input, All/Active/Errors toggle with counts, Clear all, listbox of rows) beside a reader (`mon-page`: 760px transcript column + 190px sticky stats margin). Below 760px the reader becomes a fixed full-screen slide-in with a sticky "← Requests" back button ([app.css L761-L775](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L761-L775)).

### Other surfaces

- **Chat drawer**: fixed right sidebar, 420px, `top:60px; bottom:var(--foot)`, slides via `transform: translateX(100%)` ([app.css L798-L804](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L798-L804)).
- **Lock screen** (API key set): whole body replaced by one centered panel over a canvas "contour terrain" ([app.css L163-L186](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L163-L186)); strings: "This server asks for a key", "Paste the key it was started with (--api-key). It stays in this browser." ([i18n-en.js](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/i18n-en.js)).
- **Dialogs**: pricing/totals, support, share card, bench panel — all `<dialog>`/scrim over `rgba(8,10,12,.6-.82)` + `backdrop-filter: blur(3-6px)`.

---

## 2. Metrics & data presentation (exactly what, and how)

### 2.1 Hero — the two speed numbers + expert map

[app.js drawHero L46-L83](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L46-L83):

- **Decode**: headline number `dec.toFixed(1)` + `<small>tok/s</small>`, font `clamp(56px, min(7.5vh, 5.2vw), 128px)`, mono, tabular-nums, letter-spacing −.045em. **Qualifier chips** next to the label state the window and scope: "last 2 s", "all slots", "last request" (`hero.last2s`, `hero.allSlots`, `hero.decodeLastRequest`). Sub-line: "16 slots · busy/idle". The number's **color is the heat scale** — `heatAt(clamp(dec / heatTop(best, dec)))`, i.e. ember-gold proportional to the session-best rate ([app.js L57](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L57)). Under it: a 60-second `miniChart` (area+line, one axis tick at top-right, e.g. "1.5k") with a **hover overlay**: guide line + dot + "412 tok/s · 23 s ago" ([console-kit.js hoverChart L61-L91](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-kit.js#L61-L91)). Tooltip (title attr): best decode since start (rate, request id, tokens, time) + conversation-cache line.
- **Prefill**: same pattern. Live value = `prefill_tok_s_mean` while reading; idle value = newest finished request that really read ≥512 new tokens (`MIN_READ = 512`, [topbar.js L12-L23](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L12-L23)) — "a cached follow-up has no meaningful rate". Sub-line: "last prompt 41 tok in 0.01 s · 98% cached". Tooltip: last prompt, prefix-cache hit %, best prefill.
- **Experts** (MoE) / **Weights** (dense): headline = VRAM share % + tier legend "VRAM 100.0% · CPU-RAM 0.0%" (adds to 100%; SSD tier appears only while spilling, turning the heading amber — `experts.ssdInUse`). Below: the **hex map** (see §5.1). Key line under the map: "18 experts a cell · Glow: busier than usual" style captions (`experts.shownLine`, `experts.mapTitle`).

### 2.2 Tabs (Console panel)

Tab labels carry **count badges** (`<em>`): Requests → queued count (hot) or total; Slots → "3 active"/"1 active"; Hardware → "2 GPUs"; Logs → warning count (warn color) or line count ([app.js drawTabs L385-L396](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L385-L396)).

**Requests tab** ([console-panes.js L155-L240](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L155-L240)):
- **Queue**: summary line "{n} prompt waiting · {n} tok to read" + table (API, prompt tokens, waited m:ss) or "Queue empty · no request is waiting".
- **Recent requests table**: time · id (odd finish reasons marked `· length`/`· error` in warn/err color) · model (multi-model) · slot (multi-slot) · endpoint (`/v1/chat/completions` → "chat") · duration · prompt tokens · cache % · prefill rate · TTFT · output · rate tok/s · draft accept % · expert-hit % (last two columns appear only when any request has them). Live rows are accent-colored (`tr.live td { color: var(--accent) }`). Counts read short ("16.7k", "1.2M") with the exact number in the cell's `title`.
- **Tokens per request**: stacked-column SVG chart of the last 24 requests — "Prompt read" (gray) under "Generated" (accent), axis ticks 10.0K/5.0K/0, x-labels "Oldest"→"Latest" ([ctxHistory L200-L219](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L200-L219)).
- **Last request / Best since the server started**: kv lists (prompt, prefix cache hit, decode; best decode + best prefill with tooltips naming the request).
- **Conversation cache**: parked tokens/bytes, evictions, refused, last restore.
- **Totals**: requests served, tokens written, prompt tokens, reused from cache, time reading, time generating, average decode, average read, counting since.

**Slots tab** ([console-panes.js L5-L153](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L5-L153)): layout adapts to slot count — 1 = full-width card, 2 = side-by-side, 3–4 = 2×2 quarter cards, >4 = two columns of compact rows (only busy/recent slots listed). Each card's sections share a 4-row subgrid (heading / figure / graphic / detail rows) so cards line up; a section another slot has but this one lacks "keeps its column, empty, so the cards line up":
- **Current/Last request**: huge tok/s (or prefill progress % while reading) + output/max_tokens with a 4px progress bar, prompt, TTFT, elapsed/duration.
- **Context**: `used / n_ctx · %` + a **stacked bar** of cached prefix / prompt read / generated ([slotParts L55-L59](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L55-L59)) + cache hit %, read time.
- **Drafting** (speculative decoding): acceptance % headline, **position histogram** — one bar per draft position, height = acceptance at that position (`accept_pos`, `.pos i` with per-bar tooltip "position N · X%"), plus avg window, drafts accepted/offered, **tokens/step** (`1 + draft_len × acc/100`), rejected ([L84-L88](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L84-L88)).
- **Expert lookups**: VRAM % headline + tier segments or a 60-cell mini hex block (`cellBlock`, 15×4) + lookups/s per tier.
- **Recent**: mini table (time, endpoint, output, tok/s) of the slot's last 6 requests.
- **Strip** spanning the card bottom (1–2 slots): decode rate over 60 s with **`accept_hist` drawn as faint vertical ticks** under the line ([slotStrip L111-L120](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-panes.js#L111-L120)).
- Compact rows (>4 slots) columns: Slot · tok/s · 60s sparkline · output · context · Accept %, with a second dim row (state, avg rate, TTFT, cache hit, draft len).

**Hardware tab** ([app.js drawHw L420-L533](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L420-L533)): "1-2 cards get the rich columns, 3-4 the compact ones, 5+ a table; the System column at the right".
- Per GPU: name + temp + PCIe link meta; **Load / Power / Temp** each = number row (with min/avg or min/max stat) + 48–90px filled-line chart (`sbChart`; power chart draws a dashed limit line at the power cap); **VRAM** as a **labelled stacked bar** — experts / KV / other / free segments with names+GiB under each segment start, and a label-collision algorithm that slides or hides labels ([labelledBar L459-L480](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L459-L480)); rich cards add a stat-cell grid: SM clock, memory clock, PCIe link, host-to-device GB/s (measured), traffic in/out, experts held, throttling.
- 5+ GPUs: table (GPU, load, VRAM, power, temp, link) + an "All GPUs" aggregate card (mean load, summed power, sample-by-sample).
- System column: **CPU per-CCD bars** (`ccd` rows: "CCD 0 ▓▓▓ 42%"), RAM labelled stacked bar (experts/other/available), disk-read sparkline + MB/s, page cache, RAM bandwidth (PENDING — hidden until the server measures it), experts in VRAM, uptime, driver + CUDA version.

**Logs tab** ([app.js L624-L699](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L624-L699)): streaming lines `time · source(server|engine) · message`, warn/err colored, newest line bright; All/Warnings filter; "Jump to latest" appears when scrolled up (follow mode with 12px threshold); ring buffer MAXLOG=400; top edge faded with `mask-image`; long engine cache lines are regex-shortened for display ("cache: restored 187k tokens in 912 ms") while the raw line stays in `title` and `/api/logs`.

### 2.3 Footer

Always-on: **ticker** = newest log line (click opens Logs; colored by level), **totals** button ("$0.42 · 1,292 requests · 134.4M prompt · 3.7M output" style, tooltip splits new/reused tokens and read/generate time; click opens the pricing dialog), **♥** support dialog. On the Requests page the footer instead shows connection state + keyboard hints ("j k move · 1–4 tabs · c copy").

### 2.4 Requests page (/api-monitor)

[monitor.js](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js): list rows = endpoint path + state/wall-clock + meta line ("17:09:43 · model · 236 tok/s" or "HTTP 500"). Detail = kick line (`POST /v1/chat/completions · model · date · state`), tabs **Read / Tools / Request / Response**, transcript with a 92px role gutter (uppercase mono role labels, localized), turns >900 chars folded with a mask fade + "Show all (12,345 characters)" button, a blinking accent **caret** while generating, tool calls/results as mono turns, and a **colophon** paragraph: "Answered in 12.7 s. First token 230 ms (17 ms reading the prompt, 2,274 tokens from cache). Then 3,000 tokens at 236 tok/s. Sent HTTP 200." ([colophon L183-L197](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L183-L197)). Sticky right margin: First token, Decode (hot while live), Prompt (+cached), Output (+thinking tokens), Wall clock, Status, Format, Tools, Request id.

---

## 3. Visual design system

### 3.1 Color — dark-only, geology-named palette

[app.css :root L4-L37](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L4-L37). **No light theme exists** (`color-scheme: dark` only).

| Token | Value | Role |
|---|---|---|
| `--basalt-950` | `#090B0D` | page bg, popovers |
| `--basalt-900` | `#0C0F12` | surface |
| `--basalt-800` | `#12161A` | raised / bar tracks |
| `--basalt-700` | `#1E252B` | raised elements |
| `--basalt-500/300` | `#56616C` / `#9AA4AD` | borders / dim text |
| `--accent` | `#FF7A3D` | ember orange: live values, active tab underline, links |
| `--ember/-hot/-deep` | `#F2662B` / `#FFB547` / `#B8401A` | heat-scale anchors |
| `--olivine` | `#A3B84B` | ok / "Ready" |
| `--sulfur` | `#E9C341` | warn (SSD spill, log warnings) |
| `--garnet` | `#D93A5B` | err |
| `--glass` | `#6E9CC9` | KV-cache segment |
| `--t-vram/-peer/-cpu` | `#C2CAD0` / `#9A86E0` / `#5E6A75` | expert tiers (VRAM / peer card / CPU-RAM) |
| `--fg/-2/-3` | `#E9ECEE` / `#A7B0B8` / `#7E8993` | text tiers (fg-3 documented as "5.3:1 on the ground") |

**The heat scale** is the signature: a 6-stop stone→ember→gold gradient used *only* for the live decode/prefill numbers and the expert-map canvas ([console-kit.js L98-L106](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-kit.js#L98-L106)):

```js
const HEAT = [[0,[42,51,60]],[.30,[90,42,30]],[.48,[184,64,26]],[.64,[242,102,43]],[.82,[255,181,71]],[1,[255,241,214]]];
```

Normalized against `heatTop` = max(400, session-best × 1.1 rounded up to 100) — so the color means "how close to this server's best", not an absolute rate.

### 3.2 Typography

- **Geist** (sans) for words/UI; **Geist Mono** for *all* numbers, tables, log lines, ticks — `td, th, .v, .num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }` ([app.css L48](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L48)).
- Type scale as tokens ([app.css L14-L19](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L14-L19)): `--fs-label: 11px` (section titles: **mono, uppercase, letter-spacing .12em**), `--fs-meta: 12px`, `--fs-body: 13px`, `--fs-ui: 14px`, `--fs-fig: 24px`, `--fs-hero: 64px` (hero overrides with the clamp above).
- Wordmark 700/22px −.035em; hero figures −.045em tracking; units rendered as dim `<small>`/`.u` spans beside the number ("236.2 `tok/s`").

### 3.3 Spacing, layout metrics, chrome

- `--gut: 40px` page gutter, `--head: 60px` top bar, `--foot: 36px` footer; main `max-width: 1920px; margin: 0 auto`.
- Viewport-relative sizing everywhere: hero gaps `clamp(16px, 2.4vh, 34px)`, column gaps `clamp(48px, 4.5vw, 96px)`, panel height `clamp(360px, 40vh, 520px)` — "one height for every tab and state, capped: the hero takes the rest" ([app.css L252](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L252)).
- **No card boxes with fills** — hierarchy comes from hairline borders (`--line: #1A2026`, `--line-soft: #14191E`), whitespace and type. Popovers are the exception: near-black `#090B0D`, 1px border, 6px radius, `box-shadow: 0 18px 36px -10px rgba(0,0,0,.85)` ([app.css L112-L113](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L112-L113)).
- Buttons: primary = 1px `--accent-line` border, accent text, 8px radius, `filter: brightness(1.1)` on hover; `.q` quiet twin (line border, fg-2 text) ([app.css L104-L110](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L104-L110)). Tabs: 2px accent underline animated with `transform: scaleX(0→1)` ([app.css L259-L260](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L259-L260)).
- Thin styled scrollbars; top bar and footer use `backdrop-filter: blur(10px)` over translucent bg.
- **4K handling**: `@media (min-width: 2600px/3200/3600) { :root { zoom: 1.33/1.6/2; --vw: calc(1vw / N) } }` — the whole console scales as a unit ([app.css L939-L942](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L939-L942)).
- Responsive: breakpoints at 1180/1000/760px; **container queries** on the slot table (`@container (max-width: 760/580/460px)` progressively drops columns) ([app.css L503-L516](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L503-L516)).
- `prefers-reduced-motion`: kills all animations/transitions globally; the screensaver draws one still frame; the expert map keeps heat but drops sparks/ripples ([app.css L546-L548](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.css#L546-L548), [app.js L183-L187](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L183-L187)).

### 3.4 i18n & RTL

10 locales (en, ar, es, fr, hu, it, ko, ru, tr, zh), each a 497-line dictionary loaded as a plain script; selection = localStorage `basalt-lang` → browser language → en ([i18n.js L22-L30](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/i18n.js#L22-L30)). Switching is **in-place, no reload**: swaps the dictionary, sets `<html lang>`/`<html dir>`, re-applies `data-i18n` markup, fires `BTI18N.onChange` so every view redraws from its own state (scroll positions preserved). Numbers/dates go through `Intl.NumberFormat`/`toLocaleDateString` with the locale tag (ar uses `ar-u-nu-latn`). Whole sentences per key with `{placeholders}` — "values are inserted into the sentence, so other languages can reorder words freely". [rtl.css](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/rtl.css) mirrors flex/grid/text for Arabic; charts, maps, code and the share card stay LTR; figures get `unicode-bidi: plaintext`.

---

## 4. Interactions & data flow

### 4.1 Streaming model (the important part for llama-lens)

- **One state stream for the whole shell**: `GET api/state/stream` — SSE-shaped frames (`event: state\ndata: {...}\n\n`) consumed via `fetch` + `ReadableStream` reader (no EventSource, no WebSocket anywhere) ([topbar.js stream() L25-L63](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L25-L63)). API key goes in the `Authorization` header, "never in the URL". Client retry: every 2 s; `pagehide`/`pageshow` pause/resume.
- **Server publisher** ([ui_state.py](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/util/ui_state.py)): one bounded snapshot for all clients, "no per-client queues or engine work". A worker thread recomputes the combined snapshot when a **state key changes** (model/service states, queue, live requests, startup progress) or when **1 s** has passed since the last frame; it polls the key every **0.1 s** (`self.stop.wait(.1)`). `threading.BoundedSemaphore(8)` caps concurrent clients (503 "Too many UI streams (maximum 8)"). Reconnecting clients receive the latest frame.
- **Logs stream**: `api/logs/stream?after=<cursor>&instance=<id>` — same `stream()` helper; cursor resume after reconnect, `instance_id` change ⇒ "The server restarted." note, `dropped` flag ⇒ "Some log lines were dropped from the server buffer." ([app.js L682-L699](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L682-L699)).
- **Requests page polls** instead of streaming: `api/monitor` every **700 ms while any request is live, else 2000 ms** ([monitor.js L261](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L261)); the selected request's detail is re-pulled while it is live. Polling runs **only while the view is shown** (start/stop lifecycle).
- Stale-response guards everywhere: `pullSeq`/`round` counters drop results from superseded polls ([monitor.js L233-L262](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L233-L262)).

### 4.2 Keyboard

- Console: `1`–`5` pick tabs, `L` opens Logs ([app.js L378-L383](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L378-L383)).
- Requests page: `j`/`k`/arrows move the list, `1`–`4` pick Read/Tools/Request/Response, `c` copies, `/` focuses search, `Escape` closes the reader ([monitor.js L311-L324](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L311-L324)). Keys are ignored inside inputs/dialogs; the footer prints the hints.
- Menus: ArrowUp/Down cycle items, Escape closes and restores focus to the trigger ([topbar.js L313-L322](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L313-L322)).

### 4.3 Deep links & persistence

- `#tab=req|stats|slots|hw|logs` opens a tab directly; the chosen tab persists in `sessionStorage` (`basalt.tab3`) ([app.js L368-L376](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L368-L376)).
- Chat conversation + toggles kept per browser tab; language in localStorage; API key kept "for the browser tab".

### 4.4 Hover / micro-interactions

- Hero charts: pointer-tracked guide line + dot + value/"N s ago" label that flips side past 60% width; overlay is re-applied after each redraw because "the chart is redrawn on every poll" ([console-kit.js L61-L91](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-kit.js#L61-L91)).
- Copy buttons everywhere (model id, address, build tag, request body) with a 1.5 s "Copied" state and an `execCommand` fallback "because plain http on a LAN address has no clipboard API" ([monitor.js L276-L286](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L276-L286)).
- **Two-click destructive confirm**: "Reset totals" first click arms the button ("Click again to reset", turns err-red, 4 s timeout), second click resets and keeps the old file as `.prev.json` ([app.js L787-L805](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L787-L805)).
- Model load/unload/sleep/wake: one POST per click, button shows "Loading…"/"Unloading…" until the *next state reading* confirms the transition (`settle()`), failure restores controls and shows the message for 8 s ([topbar.js L84-L109](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L84-L109)).
- Log follow-mode: auto-scroll while within 12px of the bottom; scrolling up reveals "Jump to latest".

### 4.5 Rendering discipline

- `html(el, h)` skips unchanged redraws via a WeakMap of last HTML ([console-kit.js L13-L15](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/console-kit.js#L13-L15)); top bar re-renders only when markup changes and restores focus by `data-k` ([topbar.js L263-L271](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/topbar.js#L263-L271)).
- **PENDING-field discipline**: fields the server doesn't send yet are hidden, never faked — `PENDING = { hardware: ["ram_bw_gbs"] }`, "until it arrives, its panel is hidden or shows what the server sends now, never a made-up figure" ([app.js L11-L16](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L11-L16)).
- Canvas work pauses in hidden tabs (`document.hidden`), cancels rAF on view stop, and snaps (no easing) when returning ([app.js L824-L836](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L824-L836)).

---

## 5. Distinctive / unusual presentation ideas

### 5.1 The hexagonal expert map (signature visualization)

[app.js L85-L181](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L85-L181) + canvas heat [L183-L303](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L183-L303):

- A block of **576 hexagon cells** (`MAP_CELLS`), one per 1/N of the model's experts (or dense weights by bytes), laid out in the column count that makes cells largest (`MAP_SHAPES = [72,64,48,36,32,24,18,16,12]`, hex aspect 1.1547). Rows are "bands of layers, top to bottom".
- Cell **fill = tier** (VRAM light stone, peer card violet, CPU-RAM dark outline, SSD amber); **fill-opacity rises with recent lookups** against the median cell (`0.14 + 0.26·(1−e^(−v/med/6))`).
- A **canvas overlay** draws live routing heat on top: each cell's heat = its lookups/s normalized between the 30th and 97th percentile ("so a cell glows for being busier than most, not for being looked up at all"); heat "rises fast and cools slowly" (τ up 0.25 s, down 1.4 s); **Poisson sparks** at each cell's own rate (scaled to ≤~90 sparks/s globally); the busiest cells emit **hex ripples** (outline widening ~2.4× over 0.9 s); hot cells get a wider faint glow (`globalCompositeOperation: "lighter"`).
- **Dense models**: the same map shows weights by bytes, and while a slot runs a **forward-pass sweep** animates — "each row a band of layers… the row being read lights whole, the ones above fade behind it", period log-scaled to decode speed (`clamp(3.4 − .5·log2(tps/25), 1.6, 3.4)` s); rows whose slices mostly live in RAM/SSD sweep at 0.3× speed ("a row is slow where most of its slices live in RAM").
- Cells "change only when the data does"; transitions are eased via a class toggle + double-rAF, cancelled when the tab hides.

### 5.2 Screensaver when no model is loaded

[app.js L535-L597](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L535-L597): "a field of basalt column tops seen from above" — hex cells in 5 stone tones, the logo's seven-column mark at center (middle cell ember), a soft light band crossing diagonally every ~40 s, random columns flaring ember and cooling to stone over ~9 s. Canvas at 8 fps, skipped while hidden, one still frame under reduced motion. The idle state is *branded*, not a spinner.

### 5.3 Heat-colored live numbers

The decode/prefill headline numbers are painted with the ember heat scale relative to the session best (§3.1) — speed is *read at a glance by color*, with the number itself still exact. Idle numbers fall back to plain fg.

### 5.4 Qualifier discipline

Every headline figure carries its window/scope in small text: "Decode `last 2 s` `all slots`", "Prefill `last read`", "16 slots · idle". The docs stress the live figure is "the tokens of the last 2 s summed over every generating request" while the log's per-slot rates are means — the UI labels which is which ([running.md L171-L176](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/running.md#L171-L176)).

### 5.5 Footer log ticker + pricing totals

The newest log line is *always* visible in the footer (click → Logs tab), next to a totals button that opens a **pricing dialog**: enter API prices ($/M input, output, cache write, cache hit) and see "what an API would have charged" update **as you type** (live preview recomputes the same formula as `serve/totals.py`); reset is two-click and keeps `.prev.json` ([app.js L701-L805](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/app.js#L701-L805), [docs/console.md L107-L124](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/console.md#L107-L124)).

### 5.6 Share card & Bench

Share draws a **1200×630 PNG** on canvas — procedural "contour terrain" (value-noise ridges, contour lines grey→ember on high ones, grain), the mark, model, best decode/prefill, GPU/CPU, engine build, date; "Switch style" flips to a **Salty trading-card** look (6 webp poses shipped); controls are DOM over the canvas so the export is clean; "The card is always in English, whatever the console's language" ([share.js L1-L8](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/share.js#L1-L8)). **Bench** runs 4 fixed fixtures (conv/struct/prose/prefill, fixed order because "the drafter's proposal width carries state across requests") from the browser and renders results as a card with "Run again".

### 5.7 Salty — the in-console assistant

A built-in chat assistant ("a little basalt wizard, a hexagonal stone with lava in its cracks") that runs on the loaded model with three read-only tools: `live_state`, `search_docs`, `read_doc` — it "reads the running server and these docs before he answers", folds tool calls into a "Worked" row, and waits at the drawer's foot with rotating tips in an empty chat ("I'm Salty, your Hexpert…") ([docs/console.md L37-L75](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/docs/console.md#L37-L75), [i18n-en.js chat.buddy*](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/i18n-en.js)).

### 5.8 Request monitor as a transcript reader

Requests are read as **conversations**, not log rows: role gutter, folded long turns with mask fade, a caret while streaming, thinking/answer/tool-call turns distinguished by color and mono/sans, and a prose **colophon** of the request's timing ([monitor.js readView L139-L165](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/monitor.js#L139-L165)).

### 5.9 Smaller distinctive touches

- **Draft-acceptance position histogram** (per-position acceptance bars) + "Tokens / step" = `1 + draft_len × acc/100` — a speculative-decoding metric you rarely see outside this dashboard.
- **Context stacked bar** splitting cached prefix / prompt read / generated tokens.
- **Labelled stacked VRAM bar** with a label-collision solver (segments too narrow keep only a tooltip; the last "Free" label claims the right end).
- **Per-CCD CPU load bars** (AMD chiplet granularity).
- **`accept_hist` as faint ticks under the decode strip** in slot cards.
- Version pill with commit-on-hover; "Copied" states; disabled-with-reason tooltips on model controls.
- Shortened log lines (regex-translated cache messages) with raw text in `title`.
- The whole console scales via `zoom` steps on ≥2600px windows instead of reflowing.

---

## 6. Key UI strings (quoted, en)

From [i18n-en.js](https://github.com/jesdga95/basalt/blob/2556a56532187dcd1abd70345416141f64ed51ce/serve/web/i18n-en.js) and static markup:

- Hero: "Decode" / "Prefill" / "Experts" / "Weights"; qualifiers "last request", "last 2 s", "all slots", "last read"; "1 slot · busy", "16 slots · idle" (pattern `hero.slotsBusy`).
- Tabs: "Requests", "Stats", "Slots", "Hardware", "Logs"; badges "1 active", "3 active", "2 GPUs", "N warnings".
- Slots: "Current request" / "Last request", "Context", "Cache hit", "Cached prefix", "Prompt read", "Read time", "Drafting", "accepted", "Avg window", "Drafts", "Tokens / step", "Rejected", "Expert lookups", "in VRAM", "Peer card", "Over PCIe", "From RAM", "Recent", "No slots in use", "Idle"/"Reading"/"Decoding".
- Requests: "Queue", "Recent requests", "{n} prompt waiting", "{n} tok to read", "Queue empty · no request is waiting", "Tokens per request", "Last request", "Best since the server started", "Conversation cache", "Evicted to make room", "Parking refused", "Totals", "Requests served", "Tokens written", "Reused from cache", "Time reading", "Time generating", "Average decode", "Average read", "Counting since".
- Hardware: "Load", "Power", "Temp", "Mean load", "SM clock", "Memory clock", "PCIe link", "Traffic in/out", "Experts held", "Throttling", "Page cache", "RAM bandwidth", "Uptime", "Driver", "Free", "Available".
- Logs/footer: "Connecting", "Live", "Disconnected; retrying", "The server restarted.", "Some log lines were dropped from the server buffer.", "Jump to latest", "All · Warnings", "Pricing and totals", "Support Basalt".
- Monitor: "Read/Tools/Request/Response", "Pick a request to read its prompt, thinking and answer. j and k step through the list.", "No requests yet. Calls to the API show up here as they happen.", "Tool call", "Tool result", "Copied", "Select the text to copy".
- Topbar/chat: "Ready", "Select a model", "Asleep", "Loading…", "A request is running or queued", "Message the model", "I'm Salty, your Hexpert. Ask me why a model is slow, which settings fit your cards, or what a flag does."

---

## 7. Port-candidate notes for llama-lens (source-derived)

Ranked by fit with llama-lens's existing stack (Vue3 + ECharts + pinia + vue-i18n, WS→polling degradation):

1. **Qualifier labels under headline numbers** ("last 2 s · all slots" vs "last request") — cheap, high-trust; llama-lens hero numbers currently lack window/scope qualifiers.
2. **Heat-scale coloring of live tok/s** relative to a per-host session best — a CSS-variable gradient + one normalization function; works with existing theme tokens.
3. **60 s micro-charts with hover readout** ("412 tok/s · 23 s ago") — basalt hand-rolls these in ~40 lines of SVG; llama-lens could use ECharts sparingly or copy the minimal approach for sparkline-style hero charts.
4. **Footer log ticker** (newest line always visible, click → logs) + **totals/pricing button** — fits llama-lens's portal footer; pricing dialog with live "what would this cost" preview is a differentiator for self-hosted inference.
5. **Draft-acceptance position histogram + tokens/step** — llama-lens already tracks `mtp` acceptance (inverted thresholds); the per-position histogram and tokens/step are richer presentations of data it may already receive from `/slots`.
6. **Context stacked bar** (cached / read / generated) per slot — directly portable if `/slots` exposes `reused`/`prompt_tokens`/`ctx_used` (basalt's `/slots` fields overlap llama.cpp's).
7. **View lifecycle pattern** (start/stop registration; polling & streams only while visible) — llama-lens WS/pollers could adopt the "run only between start/stop" discipline to cut background traffic.
8. **Single combined snapshot stream** (1 s + change-driven, 100 ms key check, bounded clients, latest-frame resume) — an alternative to llama-lens's per-host WS fan-out for the portal.
9. **Keyboard layer** (1–5 tabs, j/k lists, `/` search, `c` copy, `L` logs) with footer hints.
10. **Two-click destructive confirms**, **copy-with-fallback**, **PENDING-field hiding** (never render a made-up figure), **`html()` unchanged-redraw skip** — small robustness patterns worth stealing.
11. **Screensaver/idle branding** and **share-card PNG** — distinctive but heavier; consider only if llama-lens wants a "no hosts loaded" idle state or a shareable best-run card.
12. **RTL + 10-locale in-place switching** — llama-lens has 3 locales; basalt's `data-i18n` + `onChange` redraw-from-state pattern (scroll preserved) is a clean upgrade path, and `rtl.css` shows the mirror-rule approach if Arabic is ever added.

Not portable as-is: the hex expert map (needs per-expert routing data basalt's engine exposes; llama.cpp `/slots` has no equivalent), Salty (needs the docs-search backend), Bench fixtures (basalt-specific prompts).
