# Verification — Wave 3

## Task 6.1 — live E2E vs rtx:8080

**Date:** 2026-12-22 (UTC) · **Repo:** /workspace/llama-lens @ `e126f1f` (main) · **Change:** `add-basalt-support`
**Target:** live basalt 0.10.0 instance `http://rtx:8080/` (model `qwen4-a3b-ud-q4_k_m-35b-rtx`, max_context 262144)

### Setup

- Pre-existing `config/hosts.yaml` (2236 bytes, md5 `e77a5b162784eb26a1f418443dd5dda9`) backed up to
  `/tmp/opencode/hosts.yaml.bak-wave3` (copy also at `/tmp/ll-den-wave3/hosts.yaml.bak-wave3`) BEFORE modification.
  Note: `/tmp/opencode` was root-owned; backup placed there via sudo and chowned back.
- Temporary `config/hosts.yaml` written: single host `rtx-test` / "RTX basalt (live)",
  `llama: {host: rtx, port: 8080}` (backend omitted → `auto`, design D1),
  `ssh: {host: rtx, port: 22, user: root, password: dummy}`. No `${ENV_VAR}` references.
- Backend started from repo root: `nohup /tmp/ll-den-venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8123 > /tmp/opencode/ll-den-wave3.log 2>&1 &` (PID 3391).
- `frontend/dist` pre-existing (built 18:27) — NOT rebuilt (parallel agent owns build checks).
- Pollers allowed to run ~75 s before history capture (ring accumulation; ctx_used needs 60–90 s runtime).

### 1. Detection (design D1) — backend log + /api/health

Backend log (`/tmp/opencode/ll-den-wave3.log`), 2026-12-22 18:47:27:

```
2026-12-22 18:47:27,921 INFO llamalens.monitor: [rtx-test] тип бекенда: basalt
2026-12-22 18:47:27,922 INFO llamalens.basalt: [rtx-test] BasaltPoller 启动 rtx:8080（1.0s / 慢 30.0s）
2026-12-22 18:47:30,137 WARNING llamalens.ssh: [rtx-test] SSH 连接失败: AuthenticationException: Authentication failed.
```

`/health` probe found `"service":"basalt"` → BasaltPoller selected. SSH auth failure with the dummy
password is EXPECTED (task 6.1 checks are llama-API-level; `ssh_ok=false` is fine).

### 2. `GET /api/health` — captured 2026-12-22T18:48:52+00:00

```json
{"status":"ok","hosts":{"rtx-test":{"llama_online":true,"backend_type":"basalt","ssh_ok":false}}}
```

✅ `backend_type: "basalt"` present for the host.

### 3. Live basalt `/slots` reference — captured 2026-12-22T18:48:52+00:00

Direct `curl http://rtx:8080/slots` (both slots idle at that moment):

```json
[
 {"id":0,"state":"idle","is_processing":false,"ctx_used":65602,"n_ctx":262144,"tok_s":0.0,"generated":0,
  "drafts_offered":1056,"drafts_accepted":639,"ttft_s":null,
  "hit":{"vram":0.625,"peer":0.0,"cpu":0.375,"lookups_s":117492,"peer_s":0,"ram_s":43411}},
 {"id":1,"state":"idle","is_processing":false,"ctx_used":49838,"n_ctx":262144,"tok_s":0.0,"generated":0,
  "drafts_offered":445,"drafts_accepted":263,"ttft_s":null,
  "hit":{"vram":0.509,"peer":0.0,"cpu":0.491,"lookups_s":88599,"peer_s":0,"ram_s":48749}}
]
```

**drafts_offered observed: 1056 and 445 (> 0)** → `mtp_acceptance` non-null values are the expected
behavior; the D4 ring-gap null case does NOT apply here.

### 4. `GET /api/hosts/rtx-test/overview` — captured 2026-12-22T18:48:56+00:00

Key fields (both slots were actively decoding at capture time):

```
llama.backend_type: basalt
llama.online: True
llama.model: {"path": "/opt/basalt/models/Qwen4-35B-A3B-NVFP4.basalt", "name": "qwen4-a3b-ud-q4_k_m-35b-rtx",
              "total_slots": 2, "build_info": "basalt 0.10.0", "n_ctx": 262144, ...}
llama.speed_source: api
```

Slot 0 (processing):

```json
{"id":0,"state":"decoding","is_processing":true,"ctx_used":65919,"ctx_pct":25.15,"n_ctx":262144,
 "n_decoded":229,"gen_speed_tps":103.3,"drafts_offered":256,"drafts_accepted":144,"ttft_s":0.15,
 "hit":{"vram":0.561,"peer":0.0,"cpu":0.439,"lookups_s":111140,"peer_s":0,"ram_s":53348},"speculative":true}
```

Slot 1 (processing):

```json
{"id":1,"state":"decoding","is_processing":true,"ctx_used":50738,"ctx_pct":19.36,"n_ctx":262144,
 "n_decoded":426,"gen_speed_tps":160.0,"drafts_offered":439,"drafts_accepted":294,"ttft_s":0.15,
 "hit":{"vram":0.579,"peer":0.0,"cpu":0.421,"lookups_s":111140,"peer_s":0,"ram_s":53348},"speculative":true}
```

✅ Slots carry `hit` / `drafts_offered` / `drafts_accepted` / `ttft_s` as reported by the live server.
✅ Normalized aliases present (`n_decoded`, `ctx_pct`, `gen_speed_tps`, `speculative`).

Log-snapshot synthesis (design D5, decisions D13/D16) — nested at `llama.log`:

```
llama.log.available: True                      ← D16: card body renders API-derived data
llama.log.state: {"phase":"decoding","task_id":11,"n_decoded":150,"tg_tps":108.4,"tg_3s_tps":108.4,
                  "prompt_progress":null,...,"started_at":1797965345.25}
llama.log.mtp: {"acceptance":0.6257,...}       ← D13: fraction 0–1, not percent
llama.log.context: {"used":67548,"total":262144,"pct":25.8,"remaining":194596,"truncated":false}
```

### 5. `GET /api/hosts/rtx-test/history?window=300` — captured 2026-12-22T18:49:11+00:00

Series shape `{ts: [...], values: [...]}` per series; window=300:

```
ctx_used:       points=104  non_null=104  first=(1797965247.9, 48412)  last=(1797965354.9, 68432)
mtp_acceptance: points=85   non_null=85   first=(1797965247.9, 0.637)  last=(1797965354.9, 0.6266)
gen_speed:      points=107  non_null=107  first=(1797965248.9, 143.8)  last=(1797965355.1, 142.7)
prompt_speed:   points=107  non_null=107  first=(1797965248.9, 313531.25)  last=(1797965355.1, 476156.52)
```

✅ `ctx_used` present with non-null values after ~75 s runtime (48412 → 68432, rising with live activity).
✅ `mtp_acceptance` present, all non-null, values are 0–1 fractions (D13 contract). 85 points vs 104 for
ctx_used: the 19-point difference are cycles where no drafts were offered in processing slots — pushed
nothing per D4 (ring gap, not false zero). One legitimate `0.0` value observed (drafts offered, none
accepted in that interval).

**Observed artifact (not a task-6.1 failure):** `prompt_speed` values are implausibly large
(313k–476k t/s). This is the accepted D3 trade-off: basalt has no processed-token counter, so speed is
derived from `prompt_tokens / (prompt_ms/1000)` and `prompt_ms` is tiny for cached prompts. Documented
in design D3/Risks; frontend renders it as-is.

### 6. Browser verification (decision D12) — headless Chromium via omowright owned engine

Screenshots: `/tmp/ll-den-wave3/portal.png`, `/tmp/ll-den-wave3/detail.png`, `/tmp/ll-den-wave3/detail2.png`
(full-page, second detail pass). DOM-level observations:

**Portal `http://127.0.0.1:8123/`** (captured ~18:49:50):

- Host card renders with pill **backend badge "basalt"** (`.backend-badge`), host id `rtx-test`,
  model `qwen4-a3b-ud-q4_k_m-35b-rtx`, speed 275.3 tok/s, "SSH disconnected" footer (expected).
- Alert badge "1" + red card border: the inverted `mtp` danger alert (acceptance ~58% < 65) fires from
  the SYNTHESIZED value — design D4's "alerts.py untouched" wiring confirmed live.
- Usage-statistics panel: 12 requests / 477k cached / 231k processed / 12k generated — request stats
  via the synthesized `id_task` (task 2.5 path) working against the live server.

**Detail `/host/rtx-test`** (first pass ~18:50:01, slots idle):

- TopBar: **badge "basalt"** + "SSH disconnected" badge.
- LIVE OVERVIEW: Token Gen Speed (Source api), Prefill Speed, Context Usage 25.0% (65,642/262,144),
  MTP Acceptance gauge **57.8%** (red — inverted threshold firing from synthesized mtp).
- LIVE GENERATION TASKS: "Idle" phase + **"Log Live" badge** (D16: `available=True` synthesis; the
  badge's cosmetic inaccuracy for basalt is documented in D16) + synthesized Context Usage row.
- Slot table (DOM extraction, below fold in viewport shot): "Speculative Decoding Enabled",
  "Draft Acceptance 62.4%", "Cache Hit vram 1 · peer 0 · cpu 0". TTFT row absent in this pass because
  both slots were idle (`ttft_s: null` → `v-if` hides the row — correct conditional rendering).

**Detail second pass** (~18:52, slot 0 decoding, full-page screenshot `detail2.png`):

- Live-task card: phase **"Generating"**, Task ID **#16** with slot nav 1/2, Context Usage
  118,437/262,144 (45.2%), MTP Acceptance Rate 63.5%, Remaining Tokens Unlimited,
  Prompt Total 118,352 tokens — all API-derived (D5/D16).
- Slot table: "Speculative Decoding Enabled", "Draft Acceptance 61.3%", **"TTFT 10.02 s"**
  (plausible for a 118k-token prompt), "Cache Hit vram 1 · peer 0 · cpu 0", "Speed gen 70.4 t/s".

✅ Portal and detail render with the basalt badge visible; live-task card renders API-derived data
(available=True synthesis per D16); slot table shows basalt extras (drafts, hit, ttft) when present.

### Verdict

**Task 6.1: PASS.** All four API-level checks hold against the live basalt 0.10.0 instance, and the
browser check (D12) confirms the UI renders backend badge + synthesized live-task data.

### Environment restoration

- Backend PID 3391 killed; port 8123 verified free.
- `config/hosts.yaml` restored from `/tmp/opencode/hosts.yaml.bak-wave3` (md5 re-verified).
- `git status --short`: only `docs/verification-wave3.md` new (plus pre-existing untracked `.omo/`).
- No source code, tests, tasks.md, or docs/decisions.md modified. No git state changed.