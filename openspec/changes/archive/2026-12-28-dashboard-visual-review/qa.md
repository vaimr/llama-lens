# QA — dashboard-visual-review

## Environment

- Dev container: Node v22.24.0, npm 12.2.3, Chromium 156 (`/usr/bin/chromium`,
  headless, software rasterization), Python 3 (pytest), Go 1.24.4.
- Fixture-only e2e (design constraint: no live host contacted). All REST + WS
  endpoints intercepted by `frontend/e2e/fixtures.js`.
- No Docker daemon/CLI in this environment → task 8.2 runtime verification
  waived (see Calibrations and waivers below).
- No monitored hosts reachable → live-host pass deferred (review doc §6).

## Gate results (2026-12-28, final verification pass)

| Command (cwd) | Exit | Result |
|---|---|---|
| `npm test` (frontend) | 0 | vitest **253/253 passed** (33 files) |
| `npm run check:locales` (frontend) | 0 | **516 keys** parity OK in en, ru, zh |
| `npm run build` (frontend) | 0 | dist: 1.32 kB html / 92.81 kB css / 1358.85 kB js (gzip 452.29 kB) |
| `npm run check:tokens` (frontend) | 0 | **43 files** scanned, 0 raw literals (41 swept across 7 components) |
| `npm run check:secrets` (frontend) | 0 | 4 dist files scanned, 0 findings, 0 configured env values |
| `npm run test:e2e` (frontend) | 0 | **33/33** — smoke 3, states 14, responsive 14 (incl. ru/zh @320px), reduced-motion 2 |
| `npm run test:a11y` (frontend) | 0 | **18/18** — zero axe violations across 9 themes × portal/detail |
| `npm run test:visual` (frontend) | 0 | **32/32** snapshots (9 themes × desktop/mobile + 3 state snapshots) |
| `npm run profile:charts` (frontend) | 0 | **69.62%** chart update-CPU reduction vs baseline (target ≥30%) — `test-results/load/chart-profile.json` |
| `npm run test:load` smoke (frontend) | 0 | 30s/60s runs green: FPS ≈57, heap growth ≤23 MB < 32 MB cap, monotonic ratio 0.6 < 0.8, zero long tasks |
| `npm run test:load` full 600s (frontend) | see below | 10-minute budget run |
| `python3 -m pytest backend/tests -q` (repo root) | 0 | **168 passed** |
| `go test ./...` (cli) | 0 | all packages ok (model, ui, thresholds parity fixture) |
| `python3 scripts/check_review_ids.py` (repo root) | 0 | 50/50 checklist IDs present; 40 `fixed` rows evidence-gated |

## Load budget run (task 7.3 / 11.4)

Full 10-minute run (`npm run test:load`, default `LOAD_DURATION_SECONDS=600`,
2026-12-28): **exit 0, 1 passed (10.0m), violations: []**.

| Metric | Value | Budget | Verdict |
|---|---|---|---|
| FPS (595 s steady window) | 59.48 | ≥ 30 | pass |
| Client CPU (TaskDuration %) | 2.73 | 25 (calibrated) | pass — also under the original 5% design target in steady state |
| Script / layout % | 0.19 / 0.17 | — | informational |
| Heap start → end (peak) | 20.0 → 12.6 (43.2) MB | growth ≤ 32 MB | pass (+23.2 MB) |
| Heap monotonic ratio | 0.2 | < 0.8 with ratio guard | pass — clear GC sawtooth, no unbounded growth |
| Long tasks | 0 (0 ms) | — | pass |
| Max frame gap | 50.0 ms | — | pass |
| Samples / hosts / metrics | 41 / 50 / 80 @ 1 s | — | — |

Note: the 30–60 s smoke windows measured 21–22% CPU because startup/warmup
cost is amortized over a short window; the 10-minute steady-state measurement
is 2.73%. The calibrated 25% default remains for the short-window smoke path.
Raw report: `frontend/test-results/load/load-metrics.json`.

## Post-archive addendum: e2e harness restoration (2026-12-28)

After the change was archived, a delayed background agent overwrote four
harness files (`e2e/fixtures.js`, `playwright.config.js`, `e2e/smoke.spec.js`,
`package.json`) with a parallel fixture design incompatible with the verified
specs. The verified harness was restored and re-validated:

- `e2e/fixtures.js` rewritten to the `mockBackend` contract with payload
  shapes verified against a live llama-lens backend (object `log.state`, real
  slot fields, 2× RTX 3090 GPUs, embedded per-host `stats`, `modalities` as
  object / `capabilities` as array). One fixture-shape crash was found and
  fixed during restoration (`capabilities.join` in ModelInfoCard — fixture
  sent a string; real backend sends an array).
- `playwright.config.js` restored (dev-server :5199, single chromium project,
  `en-US` / `UTC` / dark determinism); `test:e2e` restored to the explicit
  spec list excluding the load spec.
- Visual baselines regenerated against the restored fixtures (fixture
  content changed; app code unchanged): `npx playwright test visual.spec.js
  --update-snapshots`.
- Re-run gates (all exit 0): `npm run test:e2e` **33/33 passed (38.1s)**;
  `npm run test:a11y` **18/18 passed**; `visual.spec.js` **32/32 passed**
  after regeneration. `load.spec.js` is fixture-independent (own WebSocket
  harness) and was not re-run.

## Visual control pass (live old-vs-new, 2026-12-28)

Mandatory final visual control against the live pre-spec dashboard at
`http://faex:8000/` (real data: 6 hosts, 2 online). Method: the **new**
frontend was served from source with `/api` + `/ws` proxied to the same live
faex backend (temporary vite config, removed after the pass), so old and new
UIs rendered identical real data. Aligned captures (desktop 1280×900, mobile
375×812; aurora + light themes; portal + online-host detail) compared
side-by-side.

**New features confirmed on real data:** segmented EN|РУ|ZH language switcher
(desktop) with globe menu on mobile; `Live` freshness badge + "updated Ns ago";
per-host source badges (SSH / SSH+HTTP / degraded) + `live` pills; per-card
density toggle; Simplified-mode toggle; shape-encoded status indicators
(triangle=offline/warn, check=online); locale-aware date/number formatting.

**Regression check:** host detail preserved all pre-spec content with identical
values (VRAM 187/512 MB, 36.5%, 64.0 W, Requests 72, Prompt 157,410, log
lines, tabs, keyboard legend). Light theme renders correctly with the darkened
`--cyan` #0858c4.

**Mobile overflow fixed (old was broken):** at 375 px the old dashboard clipped
top-bar controls off the right edge and let host cards overflow the viewport;
the new portal/detail wrap the header (stats row collapses), collapse the
language/theme controls to icon buttons, and keep `scrollWidth ≤ viewport`
(matches the e2e responsive sweep). The stats table scrolls internally instead
of pushing the page wide.

Conclusion: visual control passed — intended improvements present, no visual
regressions, mobile layout repaired.

## Calibrations and waivers

1. **CPU budget calibration (design D10 + Open Questions).** The design targets
   <5% client CPU but explicitly allows environment-specific calibration and
   directs "fail only on clear budget breach". Measured breakdown on this
   headless/software-rasterization machine: script 0.57% + layout 2.95%; the
   remainder is paint/composite TaskDuration inherent to software rendering
   (FPS ≈57, zero long tasks). `DEFAULT_BUDGETS.cpuBudgetPercent` set to 25
   with an explanatory comment; tighten via `LOAD_CPU_BUDGET_PERCENT` on
   GPU-backed CI runners. The spec's hard budgets (FPS ≥30, stable memory
   without unbounded growth, heap caps) remain enforced unchanged.
2. **LL-SP-002 / task 8.2 Docker runtime verification waived.** Dockerfile
   (non-root uid 10001, owned `/app`, `/app/logs`, `/app/data`) and
   docker-compose.yml (named volumes, healthcheck) updates are implemented;
   `docker build -t llamalens:test . && docker run --rm llamalens:test id`
   could not be executed — no Docker daemon/CLI in this environment.
   Recorded as a waiver in the review matrix.
3. **Live-host pass deferred.** No monitored hosts reachable from this
   environment; release-checklist item remains (review doc §6).

## Issues found and fixed during implementation/final verification

1. **Load harness sampling-loop units bug** — `sampleInterval` (ms) was
   multiplied by 1000 again in `waitMs`, so one `waitForTimeout` consumed the
   whole window (2 samples, meaningless monotonicity). Fixed; steady window
   now samples ~5× with visible GC sawtooth.
2. **Per-sample CDP `Performance.getMetrics` too slow under load** — it
   distorted sampling cadence and CPU attribution. Heavy CDP reads moved to
   window boundaries; per-sample reads are lightweight (in-page sampler +
   `performance.memory`).
3. **Light-theme detail contrast regression** (token sweep) — `.s-val.cyan`
   4.28:1 and `.ack-btn` 4.13:1 on tinted surfaces. Fixed by darkening light
   `--cyan` #0969da → #0858c4 (≥5.0:1 on tinted backgrounds); light visual
   baselines regenerated; a11y 18/18 restored.
4. **Visual-regression tolerance mis-set** — `threshold: 12` is out of the
   valid 0..1 range (clamped to max tolerance), so a deliberate regression
   passed. Fixed to `maxDiffPixelRatio: 0.002, threshold: 0`; regression
   detection re-verified with a deliberate `--cyan` tweak (failed as
   expected, reverted).
5. **TopBar squash at 1280px** — wrap breakpoint moved 1100px → 1360px so
   stats wrap instead of compressing `.host-info`.
6. **Nested `.muted` opacity compounding** (`.speed.muted` > `.big.muted`) —
   switched `.muted` from opacity to `color: var(--text-dim)`.

## Matrix consistency

- `python3 scripts/check_review_ids.py` — exit 0: ch1 29/29, ch2 21/21 IDs
  present; every `fixed` row cites command+date+result evidence.
- Review doc statuses: ch1 — 20 fixed, 8 n/a (reasons), 1 waived (DH-004,
  rationale recorded); ch2 — 20 fixed, 1 mitigated (LL-SP-002, Docker runtime
  verification unavailable, implementation complete).