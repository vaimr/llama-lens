# gufo-metrics-polling Specification

## Purpose

Defines the gufo polling contract: gufo-dialect slot and model normalization into the dashboard's per-host state contract, slow-cycle Prometheus `/metrics` curation exposed additively, the MTP-acceptance history source for gufo hosts, live-task state derived from the API, and tolerance of the gufo server log stream as a secondary source.

## Requirements

### Requirement: Gufo slot dialect normalization
For hosts whose backend type is gufo, the system SHALL poll `/slots` on the configured fast interval and derive per-slot: decoded count (top-level `n_decoded`, else `next_token[0].n_decoded`), context usage as prompt-only `n_prompt_tokens` plus the decoded count, context percentage over `n_ctx`, speeds from token deltas, and task lifecycle from the server-reported `id_task`.

#### Scenario: Decoding slot context includes generated tokens
- **WHEN** a gufo slot reports `n_prompt_tokens: 67` and `next_token[0].n_decoded: 269` while processing
- **THEN** the emitted slot carries a decoded count of 269 and context usage of 336 with the matching context percentage

#### Scenario: Idle slot normalized to zero
- **WHEN** a gufo slot reports `is_processing: false` with `id_task: -1`
- **THEN** the emitted slot reports zero decoded tokens, zero context usage, zero speeds, and no active task

#### Scenario: Malformed slots response tolerated
- **WHEN** `/slots` returns a body that is neither a list nor an object with a `slots` list
- **THEN** the cycle is treated as a failed poll and the existing consecutive-failure offline rule applies

### Requirement: Gufo slot extras pass through
The system SHALL pass gufo-native slot fields (`draft_rounds`, `draft_proposed`, `draft_accepted`, `n_prompt_tokens_cache`, `n_prompt_tokens_processed`, `prompt_ms`, `predicted_ms`, `task_id`, `state`, `prompt`, `model`) through to snapshot consumers unchanged, and when a slot carries a top-level `speculative` field but no `params` object, the emitted slot SHALL keep the server-reported boolean instead of overwriting it with a `params`-derived value.

#### Scenario: Draft counters survive to snapshot
- **WHEN** a gufo slot includes non-zero `draft_rounds`, `draft_proposed`, and `draft_accepted`
- **THEN** the host snapshot's slot entries contain those fields with their original values

#### Scenario: Server speculative flag preserved
- **WHEN** a gufo slot reports `"speculative": true` and has no `params` object
- **THEN** the emitted slot keeps `speculative: true`

### Requirement: Gufo model descriptor parsing
For gufo hosts the system SHALL parse `/props` on the slow interval — accepting `modalities` in both object form (`{"vision":bool,...}`) and list form (`["text","image",...]`) — and SHALL parse `/v1/models` to include `owned_by`, `context_length` as the model context size when `/props` does not report one, and `architecture.input_modalities` as a modalities fallback, alongside the existing model fields.

#### Scenario: Vision detected from object-form modalities
- **WHEN** gufo `/props` reports `modalities: {"vision": true, "video": false, "audio": false}`
- **THEN** the host model descriptor reports vision capability enabled and video/audio disabled

#### Scenario: Context length from model list
- **WHEN** gufo `/v1/models` reports `context_length: 262144` and `/props` provides no context size
- **THEN** the model descriptor's context size is 262144

### Requirement: Gufo engine telemetry from /metrics
For gufo hosts the system SHALL request `/metrics` (Prometheus text format) on the configured slow interval, parse it without external dependencies, and expose a curated subset under the existing additive `llama.telemetry` keys. A failure on any one slow-cycle endpoint SHALL NOT clear the others, and other backends SHALL keep their current `llama.telemetry` behavior (llama.cpp: empty objects; basalt: unchanged).

#### Scenario: Telemetry populated on slow cycle
- **WHEN** the slow cycle receives a valid gufo `/metrics` body containing `gufo_*` and `llamacpp:*` families
- **THEN** the snapshot's gufo telemetry carries the speculative-decode counters (draft rounds, proposed, accepted), prefix-cache queries and hits, KV cache usage, processing and deferred request counts, largest observed context, device-lost and preemption counters, request success counts by finish reason, mean latency figures (time-to-first-token, inter-token, end-to-end, queue) derived from histogram sum/count, and prompt/cached/predicted token totals

#### Scenario: Malformed metrics tolerated
- **WHEN** gufo `/metrics` returns a non-text or unparseable body
- **THEN** telemetry keeps its previous or empty state, `/slots` and `/props` results are unaffected, and no crash is raised

#### Scenario: Other backends unchanged
- **WHEN** a llama.cpp or basalt host produces an overview snapshot
- **THEN** `llama.telemetry` behaves exactly as before this change and no gufo `/metrics` request is issued for llama.cpp hosts

### Requirement: MTP acceptance series for gufo hosts
For gufo hosts the system SHALL push the speculative-decoding acceptance fraction into the existing `mtp_acceptance` history series as a 0-1 value, derived from the delta between consecutive slow-cycle samples of the cumulative proposed and accepted draft-token counters, and SHALL push nothing for an interval in which no draft tokens were proposed, leaving a gap rather than a false zero. The existing inverted-threshold acceptance alert SHALL apply to gufo hosts without threshold-rule changes.

#### Scenario: Acceptance pushed from counter deltas
- **WHEN** between two consecutive slow samples the accepted counter grows by 47 and the proposed counter by 50
- **THEN** the `mtp_acceptance` series receives 0.94 and the acceptance display and alert path consume it like any other backend's values

#### Scenario: No drafts proposed in interval
- **WHEN** between two consecutive slow samples the proposed counter does not grow
- **THEN** no acceptance value is pushed for that interval

### Requirement: Gufo live-task state from the API
For gufo hosts the system SHALL synthesize the live-task state (phase, task identity, decoded-token count, generation speed, prompt progress) from normalized gufo slot data, independent of log-stream availability, and the existing data-source labeling SHALL identify the API as that state's source.

#### Scenario: Decoding slot populates live card
- **WHEN** a gufo slot has `is_processing: true` with a growing decoded count
- **THEN** the overview snapshot's live-task state reports a decoding phase with the decoded count and the differential generation speed, and the source badge names the API

#### Scenario: Idle host live card
- **WHEN** no gufo slot is processing
- **THEN** the live-task state reports idle with zero decoded tokens rather than stale task values

#### Scenario: llama.cpp hosts unaffected
- **WHEN** a llama.cpp host with a working log stream produces a snapshot
- **THEN** its live-task state still comes from the log stream exactly as before

### Requirement: Gufo server log stream is tolerated as a secondary source
The gufo server's configured log stream (file or journal) SHALL be ingested through the existing log-polling configuration; lines no rule recognizes SHALL be skipped without errors, and the dashboard SHALL NOT claim log-derived state for gufo hosts when no lines were recognized.

#### Scenario: Unrecognized format during activity
- **WHEN** a gufo host serves active traffic while its log stream produces lines no rule matches
- **THEN** the log state machine reports no parsed task state, no error is raised, and the API-synthesized state is presented with honest source labeling

#### Scenario: Recognized lines take over when they appear
- **WHEN** a gufo log stream later emits lines the existing rules recognize
- **THEN** the established log-priority behavior applies and the source badge switches to the log stream
