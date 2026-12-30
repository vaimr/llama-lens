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

## Automated checks (final state, after all follow-up commits)

- `python3 -m pytest backend/tests -q` — **253 passed**.
- `cd frontend && npm test` — **291 passed** (36 files).
- `npm run check:locales` — **538 keys** en/ru/zh.
- `npm run build` — exit 0; `check:tokens` OK; `check:secrets` OK (4 dist files).
- `npx playwright test` (full suite: smoke/states/responsive/reducedMotion/
  **gufo 6** / visual **41** incl. 9 `detail-gufo-*` baselines / a11y **18**) —
  **99 passed**; engine-named strings and the parameterized process-panel title
  keep fixture-rendered baselines byte-identical.

## Phase 2 — deployed dashboard on faex (2026-12-30)

### Environment

- Deployed at `faex:8000` via docker compose: bind mounts for `config/hosts.yaml`,
  `.env`, `.ssh` key, `/var/log/llamalens` logs and `./data`; `extra_hosts`
  (`faex1` → host LAN address, `rtx` → LAN). Host access through `faex1` — the
  bridge-network `host-gateway` path is firewalled. Deployment notes: bind-mounted
  logs/data dirs must be `chown -R 10001` (image runs as non-root; documented in
  `docker-compose.yml.example`; the tracked compose moved to
  `docker-compose.yml.example` with the real file gitignored).
- Host config: `gufo:` section, `ssh` via key, `log.source: file`
  (`/var/log/gufo/*.log`), `systemd_unit: gufo@qwen38-xl.service` — the unit
  running the inference container (`docker run` before; gufo binary name `gufo`).

### Verified behaviors

- `/api/health` / `/api/hosts`: `backend_type: "gufo"`, `llama_online: true`,
  `ssh_ok: true`; portal card and detail header badges `gufo`; status `Online`
  (`qa2-portal.png`, `qa2-detail-hero.png`).
- Model card: `qwen3.8-flash-next`, context `262 144` (from `/v1/models
  context_length`), `vision: true` from object-form `/props modalities`,
  `owned_by: gufo`.
- Context math: `ctx_used` 601 points in a 15-min window tracking live session
  traffic (max 110 220 tokens; prompt-only `n_prompt_tokens` + decoded).
- Speeds: `gen_speed` max **51.74 t/s**, `prompt_speed` max **734.69 t/s**;
  hero cards `Source api`.
- Acceptance series: `mtp_acceptance` 11 points at slow-cycle spacing,
  **0.88–0.97** (cumulative `/metrics` counter deltas); gauge renders ~95.8%.
- Engine telemetry blocks all present with live numbers: KV Cache, "Queue is
  empty", Prefix Cache (queries 44 400 118 / hit rate 79.0%), Latency means
  (TTFT/ITL/E2E/Queue), Health 0/0, Speculative Decoding (rounds/proposed/
  accepted), Totals since start (`qa2-detail-engine.png`).
- Live card: `phase: prompt_processing` + `n_decoded 763` mid-generation with
  `log.synthesized: true`; `Live / updated 0s ago` (WebSocket stream verified:
  consecutive snapshot frames on `/ws/hosts/faex-qwen3.8-flash`).
- Service panel: `gufo@qwen38-xl.service` — `active (running)`, start timestamp,
  CPU/memory from the unit cgroup.
- No regressions: `rtx-qwen4-basalt` online with model and speeds; `rtx-qwen4`
  shows "llama offline" wording (its llama.cpp server is genuinely down; the
  engine-named badge fix applies to gufo hosts only).
- Independent visual pass over the three screenshots: filled panels, no raw
  i18n keys, no overlay/defects.

### Phase 2 screenshots

`qa2-portal.png` · `qa2-detail-hero.png` · `qa2-detail-engine.png`
(this directory).

### Post-deploy follow-up (process panel naming) — RESOLVED

Redeployed build verified: bundle carries the parameterized strings and the
payload exposes `host_metrics.process.name` (default `gufo` for gufo hosts —
the config line was removed and the new default applied). The panel initially
still reported not-found because the containerized runtime renames the process
comm: the live Top-CPU table shows the inference process as **`.gufo-wrapped`**
— so `pgrep -x gufo` legitimately finds nothing (the user's original
observation was correct). Config-only resolution `process.name: .gufo-wrapped`,
confirmed live after restart: `found: true`, pid 313987, RSS 13 935 MB,
142 threads, port 8080 parsed from cmdline, realtime CPU ~105%, uptime 12:58,
and `_model_paths` now maps the pid to the served gguf (the `model_paths=[]`
warning is gone). Documented in `hosts.example.yaml` and AGENTS.md gotchas.
