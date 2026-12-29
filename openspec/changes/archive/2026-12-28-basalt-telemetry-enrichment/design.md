# Design

## Context

- `BasaltPoller` polls `/slots` on `llama.interval` and `/props` + `/v1/models`
  on `llama.slow_interval`; state is normalized in `basalt_api.py`, snapshot
  synthesis in `monitor.py`.
- D7 deferred `/metrics`; research measured the live JSON at ~25 KB and found
  `hardware` duplicates SSH, `experts_map`/`history` are bulky and not needed
  by the dashboard. `/v1/status` is ~2 KB and directly useful.
- Constraints: additive-only API payload changes, Python 3.9 compatibility, no
  new runtime dependencies, hide-when-absent UI, en/ru/zh locale parity.

## Decisions

### D-1. Poll `/v1/status` and `/metrics` on the existing slow interval
Both endpoints share the `slow_interval` cycle already used by `/props` and
`/v1/models`; each request is isolated in its own try/except so one endpoint's
failure does not clear or block the others. No new configuration keys.

### D-2. Curate payloads in the poller, not the frontend
`_parse_status` keeps the compact status subset (service, model, loaded,
loading, asleep, auto_load, external_sleep, engine, started, uptime_s,
cache_max_tokens, load {percent, gib}, context, concurrency, vision,
structured_output, activity, startup, dialects) and drops machine/vram/models/
last_timings. `_parse_metrics` keeps totals (excluding pricing/cost fields),
best decode/prefill records, curated live (state/tokens/timings/queue/KV/slots),
up to 20 recent requests with the dashboard-relevant fields, gaps summary,
conversation summary, started/startup; it drops hardware, hardware_static,
history, experts_map, engine. Payload growth is bounded regardless of server
version.

### D-3. Additive overview contract
`_build_snapshot` emits `llama.status` and `llama.telemetry`; when a backend
does not provide them they are `{}` (llama.cpp shape stays additive-only).
`_parse_v1_model` adds status, asleep, source, created, reasoning, kv, basalt
fields alongside existing n_ctx/owned_by/modalities.

### D-4. Unified presentation with hide-when-absent
`EngineTelemetryPanel.vue` renders only when status or telemetry is non-empty.
Within it every block is gated on its own data (loading bar only with load
percent, concurrency chips only for present numbers, KV only with used and
capacity, queue only when queued > 0 or queue items exist, totals/best/gaps/
conversation/requests each independently). `HostDetailView` adds the section
only when `llama.status` or `llama.telemetry` is non-empty. Model capability
rows are individually gated. All strings live in en/ru/zh.

## Risks / Trade-offs

- [Slow-cycle `/metrics` is larger than `/v1/status`] → polled on the slow
  interval only, 20-request cap, bulky sections stripped immediately.
- [Payload growth on 1 Hz snapshot] → status/telemetry are slowly changing and
  small after curation; slow-cycle updates propagate on the next snapshot.
- [Endpoint schema drift] → malformed/unknown field types are ignored or
  default to `{}`; parsing never raises into the poll loop.
- [Frontend drift between locales] → locale-parity check plus tests in en/ru/zh.
