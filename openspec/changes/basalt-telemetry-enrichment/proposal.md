# Proposal

## Why

Research on the live basalt 0.10.0 dashboard (`http://rtx:8080/`) identified
two high-value, low-cost polling endpoints left unused by llama-lens:
`GET /v1/status` (engine state, concurrency, context ceilings, capabilities,
load progress) and `GET /metrics` JSON (authoritative session `totals`, `best`
records, live KV/queue state, recent requests, decode pause diagnostics,
conversation cache stats). D7 deferred `/metrics` only because it was assumed
to be hundreds of kilobytes and to duplicate SSH hardware telemetry; on the
live instance the JSON is ~25 KB and the poller can curate out the bulky and
hardware-duplicating sections. Enriching the model descriptor from
`/v1/models` likewise adds status/asleep/source/reasoning/KV/slots metadata
without changing existing keys.

The user directive remains: keep llama.cpp support intact and present the new
information uniformly, data-driven, hiding absent fields rather than
fabricating values.

## What Changes

- Extend `BasaltPoller`'s slow cycle to poll `/v1/status` and `/metrics`
  independently, tolerating failures per endpoint and curating snapshots into
  compact dashboard-relevant subsets.
- Enrich `/v1/models` parsing with loaded/asleep status, source, reasoning
  efforts, KV precision metadata, and basalt slot/GPU info.
- Expose additive `llama.status` and `llama.telemetry` keys in the overview
  snapshot (empty objects for llama.cpp, whose payload shape is unchanged).
- Add an `EngineTelemetryPanel` section on the host detail page (loaded only
  when `status` or `telemetry` is present) showing engine version/uptime,
  loading progress, context/concurrency, KV usage, capabilities, totals,
  best records, decode pauses, conversation cache, queue, and recent requests.
- Enrich the model card with backend capability rows when present.
- Add all new labels to en/ru/zh and cover parsing/rendering with backend and
  frontend tests.
