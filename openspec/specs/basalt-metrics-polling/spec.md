# basalt-metrics-polling Specification

## Purpose

Defines the basalt polling contract: which endpoints the dashboard reads from a basalt server, how basalt slot data is normalized into the dashboard's per-host state contract, which history series and request statistics are derived from it, and how the live-task view is produced without server logs.

## Requirements

### Requirement: Basalt slot polling and normalization
The system SHALL poll the basalt server's `/slots` endpoint on the configured fast interval and SHALL emit for every slot the original basalt fields plus normalized fields compatible with the dashboard state contract: a decoded-token count, context usage, context percentage, and generation/prompt speeds.

#### Scenario: Idle slot normalized
- **WHEN** `/slots` returns a slot with `is_processing: false` and fields `ctx_used` and `n_ctx`
- **THEN** the emitted slot carries `ctx_used` and a computed `ctx_pct` relative to `n_ctx`, with zero generation speed

#### Scenario: Processing slot reports speed
- **WHEN** a slot has `is_processing: true` and a non-zero `tok_s`
- **THEN** the emitted slot reports that value as its generation speed to dashboard consumers

#### Scenario: Malformed slots response tolerated
- **WHEN** `/slots` returns a body that is neither a list nor an object with a `slots` list
- **THEN** the poller treats the cycle as a failed poll instead of crashing, and the existing consecutive-failure offline rule applies

### Requirement: Basalt-native extras pass through
The system SHALL pass through basalt-native slot fields (`hit`, `drafts_offered`, `drafts_accepted`, `ttft_s`, `tok_s`, `generated`, `prompt_tokens`, `state`) unchanged so downstream consumers can render them.

#### Scenario: Extras survive to snapshot
- **WHEN** a basalt slot includes `hit` and `drafts_accepted`/`drafts_offered`
- **THEN** the host snapshot's slot entries contain those fields with their original values

### Requirement: Context and acceptance series from API
For basalt hosts, the system SHALL push `ctx_used` into the context history series and SHALL push the draft-acceptance fraction (`drafts_accepted / drafts_offered`, a 0-1 value — the system-wide acceptance unit that consumers scale by 100 for display and alerts) into the `mtp_acceptance` history series, using the API as the source instead of log parsing.

#### Scenario: Acceptance series populated
- **WHEN** a basalt host serves requests with draft tokens offered and accepted
- **THEN** the `mtp_acceptance` history series receives acceptance-fraction values (0-1), and the existing low-acceptance alert rule can fire on them

#### Scenario: No drafts offered
- **WHEN** no draft tokens have been offered for the measured interval
- **THEN** no acceptance value is pushed for that interval, leaving a gap rather than a false zero

### Requirement: Request statistics without task ids
The system SHALL count requests, processed tokens, generated tokens, and cached tokens for basalt hosts from slot state transitions and normalized fields, without relying on llama.cpp's `id_task` field.

#### Scenario: Request counted on transition
- **WHEN** a basalt slot transitions from idle to processing and later back to idle
- **THEN** one request is counted with its prompt-token and generated-token totals

### Requirement: Live task view without logs
For basalt hosts where log parsing is unavailable, the system SHALL synthesize a live-task state compatible with the existing dashboard live-task card from slot state (phase, decoded count, speed, prompt progress).

#### Scenario: Live card populated from API
- **WHEN** a basalt host has a slot in processing state and log polling is unavailable
- **THEN** the overview snapshot contains a live-task state with phase and progress derived from slot fields

### Requirement: Basalt model info parsing
The system SHALL parse basalt's `/props` and `/v1/models` responses on the configured slow interval into the dashboard model descriptor (name, path, context length, modalities, capabilities).

#### Scenario: Model info from props
- **WHEN** `/props` returns `model_alias`, `model_path`, `modalities`, and a `basalt` object with `capabilities`
- **THEN** the host model descriptor is populated from those fields

### Requirement: Basalt cached-token normalization
The system SHALL derive a per-slot cached-prefix prompt-token count from the basalt slot's `reused` field and SHALL emit it as a normalized slot field compatible with the dashboard state contract, alongside the freshly-processed prompt-token count derived from `prompt_tokens` and `reused`.

#### Scenario: Cached prefix reported from reused
- **WHEN** a basalt slot reports `prompt_tokens` 1000 and `reused` 400
- **THEN** the emitted slot carries a cached-prefix count of 400 and a freshly-processed prompt-token count of 600

### Requirement: Basalt cached-token unknown semantics
When the basalt slot's `reused` value is unavailable, the system SHALL report the cached-prefix count as unknown rather than zero, so consumers can distinguish "no cache hits" from "cache not reported", and SHALL report the freshly-processed count as equal to `prompt_tokens`.

#### Scenario: Reused unavailable reported as unknown
- **WHEN** a basalt slot reports `prompt_tokens` 800 and no `reused` value
- **THEN** the emitted slot reports the cached-prefix count as unknown (null) and the freshly-processed prompt-token count as 800
