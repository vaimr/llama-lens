# basalt-telemetry Specification

## Purpose

Defines how llama-lens consumes basalt's `/v1/status` and `/metrics` JSON
endpoints on the slow polling cycle, exposes the curated data additively to the
overview snapshot, enriches the model descriptor from `/v1/models`, and presents
it uniformly in the host detail UI with graceful hiding when fields are absent.

## Requirements

### Requirement: Slow-cycle status and metrics polling
The system SHALL request basalt's `/v1/status` and `/metrics` endpoints on the configured slow interval, independently of `/props` and `/v1/models`; a failure or malformed response from one endpoint SHALL NOT clear or block the others.

#### Scenario: Slow cycle populates status and telemetry
- **WHEN** the slow cycle receives valid `/v1/status` and `/metrics` responses
- **THEN** the poller state carries curated status and telemetry subsets

#### Scenario: Endpoint failure isolated
- **WHEN** `/v1/status` fails while `/metrics` succeeds
- **THEN** the poller keeps an empty status and retains telemetry (and vice versa)

### Requirement: Curated status snapshot
The system SHALL retain dashboard-relevant status fields (engine, uptime, loaded/loading/asleep flags, load progress, context limits, concurrency, vision, structured output, dialects, activity, startup) and SHALL exclude bulky sections (`machine`, `vram`, `models`, `last_timings`).

#### Scenario: Status subset stored
- **WHEN** `/v1/status` returns engine, load, context, concurrency, vision, structured output, dialects, and bulky sections
- **THEN** the curated status contains the dashboard fields and omits the bulky sections

#### Scenario: Malformed status tolerated
- **WHEN** `/v1/status` returns a non-dict JSON body
- **THEN** the parser returns an empty mapping instead of raising

### Requirement: Curated telemetry snapshot
The system SHALL retain dashboard-relevant telemetry fields (totals excluding pricing, best decode/prefill records, live KV/queue/state, recent requests capped at 20, decode-gap summary, conversation-cache summary) and SHALL exclude bulky or hardware-duplicating sections (`hardware`, `hardware_static`, `history`, `experts_map`, `engine`).

#### Scenario: Bulky sections stripped
- **WHEN** `/metrics` includes `hardware`, `history`, `experts_map`, and `engine`
- **THEN** the curated telemetry snapshot does not contain those keys

#### Scenario: Malformed telemetry tolerated
- **WHEN** `/metrics` returns a non-dict JSON body
- **THEN** the parser returns an empty mapping instead of raising

### Requirement: Additive snapshot keys
The system SHALL expose curated status and telemetry in the overview snapshot under additive `llama.status` and `llama.telemetry` keys; hosts whose backend does not supply them (including llama.cpp) SHALL receive empty objects and all existing snapshot fields SHALL remain unchanged.

#### Scenario: llama.cpp snapshot unchanged apart from additive empty keys
- **WHEN** a llama.cpp host produces an overview snapshot
- **THEN** `llama.status` and `llama.telemetry` are `{}` and existing keys keep their prior values

### Requirement: Model descriptor enrichment
The system SHALL parse `/v1/models` entries to include model status, asleep flag, source, creation time, reasoning efforts, KV cache metadata, and basalt slot/GPU metadata whenever present, alongside the existing model fields.

#### Scenario: Enriched model fields
- **WHEN** `/v1/models` includes `status.value`, `reasoning`, `kv`, and `basalt`
- **THEN** the model descriptor reflects those values without removing existing fields

### Requirement: Engine telemetry and model capability UI
The host detail page SHALL render an engine/telemetry section only when the snapshot carries status or telemetry, and SHALL render each sub-block independently only when its data is present; the model card SHALL render new capability rows only when their data is present. Every new label SHALL exist in en, ru, and zh.

#### Scenario: Hidden when absent
- **WHEN** a host snapshot has empty `status` and `telemetry`
- **THEN** the engine/telemetry section is not rendered

#### Scenario: Live basalt data rendered
- **WHEN** status and telemetry contain concurrency, KV, totals, best, queue, and requests
- **THEN** the panel renders those blocks with localized labels and no raw translation keys