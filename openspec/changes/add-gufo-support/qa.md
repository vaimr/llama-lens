# QA — add-gufo-support

## Phase 1 — sandbox dashboard against live gufo (2026-12-29/30)

### Environment

- Live gufo 0.45.0 (`faex:8080`, model `qwen3.8-flash-next`, MTP speculative decoding),
  probed read-only; activity sampling strictly as background tasks (shared-endpoint
  constraint — this session is served by that server).
- Local dashboard instance on `127.0.0.1:8100` (isolated QA `base_dir` under
  `.gufo-probe/qa/`, temporary gitignored config: `gufo:` host section,
  `log.source: file`; SSH to faex unreachable from the sandbox — host metrics
  absent by design; the runtime `config/hosts.yaml` untouched).

### Verified behaviors

- **Backend badge `gufo`**: auto-detection resolved `gufo` live with no explicit
  backend (generic `/health`, `/v1/models owned_by` marker) — `/api/health`,
  `/api/hosts` and the overview all report `backend_type: "gufo"`; portal card and
  detail header badges render `gufo` (`qa-portal.png`, `qa-detail-hero.png`).
- **Model card**: context `262 144` from `/v1/models context_length`, vision
  capability `true` from object-form `/props modalities` (previously rendered
  inverted), `owned_by: gufo`.
- **Context math (prompt-only + decoded)**: mid-generation API capture — slot
  `n_prompt_tokens 67` + `n_decoded 95` → `ctx_used 162`; during activity the
  `ctx_used` series tracked live traffic (max 169 932 points captured).
- **Speeds**: `gen_speed` series up to 35.6 tok/s and `prompt_speed` up to
  455 tok/s during background-sampled activity; hero cards show `Source api`.
- **Acceptance series**: `mtp_acceptance` received points from `/metrics` counter
  deltas (0.9412 / 0.9592 / 0.9655 …), gauge renders ~94–96 %; no fabricated zeros
  between samples (gap rule).
- **Engine telemetry blocks**: all curated groups rendered from `/metrics` —
  Speculative Decoding (Rounds 1 304 / Proposed 4 221 / Accepted 3 844), Prefix
  Cache + Hit Rate, Latency means (E2E 55.46 s, Queue Delay 15.78 s), Health,
  Totals Since Start; zero-depth queue shows the explicit "Queue is empty" line;
  no raw i18n keys (`qa-detail-engine.png`).
- **Live card**: `phase: decoding` + `synthesized: true` while generating
  (API-level capture), `Idle` with zeroed `0 / 262 144` and the `API` source
  badge when idle (`qa-detail-hero.png`); recognized-log lines keep priority.
- Trends header names the engine: `HISTORICAL TRENDS → gufo` (`qa-detail-engine.png`).
- SSH-disconnected panels honestly show "Data unavailable (SSH disconnected)";
  the WS→polling degradation path was exercised first-hand (sandbox env initially
  lacked the `websockets` package; after installing the declared dependency,
  "Live / updated 0s ago" and `WebSocket … [accepted]` confirmed).

### Phase 1 screenshots

`qa-portal.png` · `qa-detail-hero.png` · `qa-detail-engine.png` · `qa-detail-slots.png`
(this directory).

## Automated checks (final state)

- `python3 -m pytest backend/tests -q` — **250 passed**.
- `cd frontend && npm test` — **285 passed** (35 files).
- `npm run check:locales` — **535 keys** en/ru/zh.
- `npm run build` — exit 0; `check:tokens` OK; `check:secrets` OK (4 dist files).
- `npm run test:e2e` — green incl. new `gufo.spec.js` **6 passed**
  (badge, slot acceptance 94.0 % + draft rounds, engine blocks, API badge,
  trends header; fixture-only, live-captured payload shapes).
- `npm run test:visual` — **41 passed** (9 new `detail-gufo-*` baselines across
  all 9 themes; 32 pre-existing baselines unchanged and passing).
- `npm run test:a11y` — **18 passed**.

## Phase 2 — deployed dashboard on faex (PENDING)

Blocked on the user deploying the new build to `faex:8000`. Checklist (same as
phase 1, for host `faex-qwen3.8-flash` with working SSH host metrics and the
gufo file log configured): backend badge `gufo`; model card vision + context
262 144; ctx growth with decoded tokens under load; speeds; acceptance series
points; engine telemetry blocks; live card decoding/idle with `api` badge;
no regressions for llama.cpp/basalt hosts on the deployed instance.

Results will be appended here after deployment; only then archive the change
(per the archived basalt-changes convention).
