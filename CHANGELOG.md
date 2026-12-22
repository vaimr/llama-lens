# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Basalt inference backend support** — llama-lens now monitors [basalt](https://github.com/jesdga95/basalt) servers alongside llama.cpp.
- Config field `llama.backend` (`auto` | `llamacpp` | `basalt`, default `auto`): with `auto`, the backend type is detected once per connection by probing `/health` for the `"service": "basalt"` marker (llama.cpp's `/health` has no such field).
- New `BasaltPoller` (`backend/pollers/basalt_api.py`) that reads basalt's `/slots`, `/props`, and `/v1/models` endpoints and normalizes basalt slot fields into the existing per-host state contract. `/metrics` is deliberately not polled (large payload, overlaps SSH host metrics).
- Additive payload key `backend_type` in `/api/health` host entries, the host overview snapshot `llama` dict, and portal `/api/hosts` entries.
- Backend badge in the UI showing the resolved inference backend on the portal host card and the host detail view.
- New slot metrics rendered when present in basalt `/slots` data: draft-acceptance rate (speculative decoding), cache-hit breakdown (vram / peer / cpu), and TTFT (time to first token).
- History series `ctx_used` and `mtp_acceptance` are now sourced from the basalt API for basalt hosts, so existing trend charts and the inverted-threshold MTP alert work without server logs.

### Notes

- Basalt hosts may need a per-host `thresholds.mtp` override: observed draft acceptance runs ~55–75%, while the default inverted `mtp` thresholds (warn 80 / danger 65) would false-alert. Defaults are unchanged; llama.cpp hosts keep current behavior.
- Existing `hosts.yaml` files work unchanged — `llama.backend` defaults to `auto`.
- No breaking changes: llama.cpp hosts behave exactly as before; the snapshot `llama` key and `llama_up` / `llama_down` event names are preserved.

### Prior release

- v1.2.0 (2026-09-17) — trilingual README refresh (badges, why-star, comparison table, localized portal screenshots); no code changes.