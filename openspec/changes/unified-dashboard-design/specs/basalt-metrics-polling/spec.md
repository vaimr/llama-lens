# Spec Delta

## ADDED Requirements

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