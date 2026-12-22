# Research index — llama-lens

> Living index of research waves. Detailed documents live in `docs/research/` (split because a single file exceeded ~3000 tokens).

## Documents

| Doc | Wave | Scope |
|---|---|---|
| [research/basalt-dashboard-catalog.md](research/basalt-dashboard-catalog.md) | 2026-12-22 | **Source-code catalog** of the basalt 0.10.0 web dashboard (`github.com/jesdga95/basalt` @ `2556a56`): layout, metrics, visual system, interactions, distinctive ideas, port-candidate notes. All claims carry GitHub permalinks. |
| [research-basalt-dashboard.md](research-basalt-dashboard.md) | 2026-12-22 | **Live inspection** of the served dashboard at `http://rtx:8080/` (endpoints, payloads, runtime behavior). Russian. |

## Эталонные проекты / Reference projects

1. **basalt** (`jesdga95/basalt`, v0.10.0) — the primary reference of this wave. Local inference engine (NVIDIA Blackwell) whose server ships a zero-dependency vanilla-JS dashboard at its root URL. Stack: Python BaseHTTP server + 13 plain `<script>` files, one 942-line CSS file, Geist/Geist Mono variable fonts, hand-rolled SVG/canvas charts, 10 locales + RTL. Architecture highlights: one combined state snapshot streamed over SSE-shaped `fetch` frames (1 s cadence + change-driven at 100 ms key checks, bounded 8 clients, latest-frame resume), view lifecycle with `start()/stop()` so polling runs only while visible, master–detail request monitor. → full catalog in `research/basalt-dashboard-catalog.md`.
2. **llama.cpp built-in webui** (`ggml-org/llama.cpp`, `tools/server/webui`) — the server llama-lens already monitors; a minimal separate app compared against basalt's console. Context only; not re-investigated this wave (the request scoped out boilerplate comparisons).
3. **vLLM / Ollama** — metrics-only or no built-in dashboard respectively; relevant as the "no UI to port from" baseline (both expose Prometheus-style metrics that llama-lens could scrape instead). One-line context, no deep dive.

*Best-practice articles (2–3) were not collected in this wave: the request explicitly scoped the work to a basalt source catalog ("skip generic LLM-server-dashboard boilerplate — I need specifics"). Candidate follow-up wave: monitoring-dashboard UX articles + a comparison against Grafana/llama.cpp webui conventions.*

## UX-паттерны / UX patterns (extracted from basalt, see catalog §4–§5)

- **Qualifier discipline**: every headline number states its window and scope ("last 2 s · all slots" vs "last request"); idle vs live values are visually distinct (heat color vs plain fg).
- **Heat-scale numbers**: live tok/s painted on a stone→ember→gold gradient normalized to the session best — speed readable by color at a glance.
- **Micro-charts with hover readout**: 60 s SVG area/line charts, single top tick, pointer guide + "412 tok/s · 23 s ago".
- **Tabs with count badges** (queued, active slots, GPU count, warning count) + keyboard 1–5 / `L`; `#tab=` deep links; sessionStorage persistence.
- **Master–detail request monitor**: list (search + All/Active/Errors) beside a transcript reader with role gutter, folding, streaming caret, prose colophon, sticky stats margin; j/k/1–4/c// keys.
- **Footer ticker**: newest log line always visible (click → Logs), beside totals → pricing dialog with live "what would this cost at API prices" preview.
- **Adaptive density**: slot cards 1/2/3–4/>4 → full/half/quarter/compact-rows; GPU cards 1–2 rich, 3–4 compact, 5+ table + aggregate; container queries drop table columns progressively.
- **Two-click destructive confirms**, copy-with-`execCommand`-fallback, disabled-with-reason tooltips, "Jump to latest" log follow.
- **Idle branding**: screensaver (hex basalt-column field) when no model is loaded; lock screen over procedural terrain.
- **In-place i18n**: 10 locales, no reload, redraw-from-state with scroll preserved; full RTL mirror with charts/code kept LTR.
- **Reduced motion**: global kill-switch; canvas animations degrade to still frames.

## Архитектурные рекомендации / Architectural recommendations (for llama-lens porting)

From catalog §7 (ranked there by fit):

1. **Data flow**: basalt's single combined snapshot publisher (`serve/util/ui_state.py`: change-key check every 100 ms, 1 s frame cadence, one shared frame for all clients, `BoundedSemaphore(8)`, reconnect → latest frame) is a clean alternative to per-host WS fan-out for the portal; its client side (`stream()` in `topbar.js`: fetch+ReadableStream, 2 s retry, header-only auth, pagehide/pageshow pause) maps onto llama-lens's existing WS→polling degradation.
2. **View lifecycle**: register views as `{start, stop, state?, unlocked?}`; polling/streams/rAF/key handlers live strictly between start/stop — cuts background traffic and hidden-tab canvas work.
3. **Render discipline**: `html(el, h)` WeakMap skip-unchanged redraws; stale-response guards (`pullSeq`/`round`); PENDING-field rule — hide a panel/row until the server sends the field, "never a made-up figure".
4. **Charts**: hand-rolled 100×100-viewBox SVG (`preserveAspectRatio="none"`, `vector-effect="non-scaling-stroke"`) for micro-charts is ~40 lines and dependency-free; ECharts remains right for the big trend charts llama-lens already has.
5. **Metrics presentation**: draft-acceptance position histogram + "tokens/step", context stacked bar (cached/read/generated), `accept_hist` ticks under the decode strip — portable if llama-lens's `/slots` sources expose the same fields (basalt `/slots`: `tok_s, drafts_offered, drafts_accepted, ttft_s, ctx_used, accept_hist, accept_pos, hit{vram,peer,cpu}, reused, prompt_tokens`).
6. **Theming**: single dark palette with geology-named tokens + one heat gradient; type scale as CSS tokens (11/12/13/14/24/64); mono-for-numbers + tabular-nums; hairline borders instead of filled cards; `zoom` steps for ≥2600px windows.
7. **Standards/formats**: basalt also exposes Prometheus text (`/metrics?format=prometheus`, `basalt_*` names, high-water-mark gauges, ready PromQL in `docs/metrics.md`) — relevant if llama-lens ever adds scrape-based history instead of its own ring buffers.

## Next steps

- Combine the catalog with the **live browser inspection** (planned) → **ranked list of port candidates** for llama-lens (catalog §7 is the source-derived draft ranking).
- Optional follow-up wave: best-practice articles + llama.cpp webui comparison.
