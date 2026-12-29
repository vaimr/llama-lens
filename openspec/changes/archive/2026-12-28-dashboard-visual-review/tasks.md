# Tasks

## 1. Review record and deterministic test harness

- [x] 1.1 Create `docs/dashboard-visual-review.md` with scope/method, a `ch1.yml` matrix naming every ID with initial disposition (`open`/`n/a`/`deferred` + reason), and a `ch2.yml` matrix naming every `LL-*` ID with its spec mapping; verify a small node/python check confirms every ID from `docs/research/ch1.yml` and `docs/research/ch2.yml` appears in the document.
- [x] 1.2 Add `@playwright/test` and `@axe-core/playwright` devDependencies, `frontend/e2e/` config, deterministic API route fixtures and a WebSocket fixture shim (portal/detail/history/stats/events, theme/locale/viewport helpers), and scripts `test:e2e`, `test:visual`, `test:a11y`, `test:load`; verify a smoke spec renders portal and detail from fixtures with no live host and `npm test` still passes.
- [x] 1.3 Update `AGENTS.md` testing section with the new frontend e2e/visual/a11y/load/guard script names and fixture-only requirement; verify the documented commands exist in `frontend/package.json`.

## 2. Theme contrast and token discipline

- [x] 2.1 Extend semantic tokens in `frontend/src/theme/global.css` and replace raw color literals in `frontend/src/components/**`, `frontend/src/views/**` and non-token theme CSS with tokens/`color-mix()`; add `frontend/scripts/check-tokens.mjs` (`npm run check:tokens`) with a seeded failing sample; verify the guard passes on the repo, catches a seeded literal, and `npm run build` succeeds.
- [x] 2.2 Add per-theme axe contrast tests for portal and host detail in `frontend/e2e/a11y.spec.js`; adjust token values in the 9 theme files until contrast passes for text (≥4.5:1 normal, ≥3:1 large/UI boundaries) with zero violations; verify `npm run test:a11y` passes for all 9 themes.
- [x] 2.3 Add disabled/focus-visible styling checks (semantic disabled attributes + distinguishable contrast/non-color cue + focus ring ≥3:1); verify unit/e2e assertions cover disabled and focus states across a light and a dark theme, and update `docs/dashboard-visual-review.md` rows for ch2 `LL-VS-001` and ch1 `VS-001`/`VS-002`/`VS-005` with evidence.

## 3. Motion preferences, simplified mode, density, and responsive layout

- [x] 3.1 Add global `prefers-reduced-motion` CSS and `frontend/src/motion.js`; bypass `useCountUp` interpolation, gauge/chart animation, and smooth scrolling when reduced motion is active; verify vitest tests for `useCountUp`/scroll behavior and an e2e reduced-motion check report no infinite animations and durations ≤50 ms.
- [x] 3.2 Add persisted simplified mode (`llamalens.simplified`), header toggle, `html[data-simplified]` CSS removing backdrop-filter/glow, and an FPS monitor that suggests simplified mode when sustained FPS < 30 with ≥20 cards; verify unit tests for persistence/suggestion logic, e2e computed `backdrop-filter: none` in simplified mode, and update matrix rows `LL-VS-004`.
- [x] 3.3 Implement `HostCard` compact (default) / expanded modes with persisted preference (`llamalens.portal.density`), mobile compact default, accessible toggle, and hidden/shown metrics per design D5; verify component tests for compact/expanded/persistence/mobile default and e2e toggle+reload behavior; update matrix row `LL-VS-003`.
- [x] 3.4 Fix responsive wrapping/collapse in BrandBar, TopBar, DetailFooter, StatsPanel and portal/detail grids; verify e2e width sweep at 320/375/768/1280/1920 reports `document.scrollWidth <= viewport.width` for both views; update matrix rows `LL-VS-001` responsive part, `LL-AC-003` layout part, `ch1 VS-004`/`I18-002` evidence in `docs/dashboard-visual-review.md`.

## 4. Accessibility

- [x] 4.1 Create `StatusIndicator.vue` with shape+color+localized aria-label (online circle/check, offline diamond/cross, warning triangle) and replace color-only `.dot` uses in HostCard/TopBar and related status surfaces; verify component tests for shape/label/locales and a grayscale e2e assertion distinguishes all three states; update matrix row `LL-AC-002`.
- [x] 4.2 Rework `LanguageSwitcher.vue` to show visible segmented EN | RU | ZH choices on desktop and a globe-labeled menu button on mobile (focus-trapped, localized aria labels); add all keys to en/ru/zh; verify component/e2e tests for desktop visibility, mobile selection, aria-pressed/expanded, focus return, and locale parity; update matrix row `LL-AC-003`.
- [x] 4.3 Add `.sr-only`, `frontend/src/chartSummary.js`, TrendChart `role=img` aria summary + hidden recent-values table, and localized accessible summaries for BarCard/GaugeCard sparklines/microcharts and SlotTable composition/histogram strips; verify unit tests for summary/trend computation and aria/table output, plus localization in all 3 locales; update matrix row `LL-AC-001`.
- [x] 4.4 Implement `useFocusTrap` composable and apply it to `ShortcutHelp.vue` and the mobile language/theme menus (initial focus, Tab/Shift+Tab trap, Escape close, return focus to trigger, aria-modal/dialog); verify component/keyboard tests confirm focus cannot leave the dialog and returns on close; update matrix rows `ch1 IC-002` in `docs/dashboard-visual-review.md`.

## 5. Stream state, freshness, pause, and data states

- [x] 5.1 Refactor `frontend/src/stream.js`: expose `status` (`loading|ready|error`), `error`, `retry`, `lastUpdated`, `pollIntervalMs`, `stale`, transport; persist paused/mode per host; start fallback polling immediately on WS close while reconnecting; prevent overlapping polls and ignore stale responses with sequence/abort guards on history loads; verify vitest fake-timer tests cover fallback timing, stale threshold, single in-flight, stale-response discard, and status transitions.
- [x] 5.2 Add freshness indicators to BrandBar/TopBar: live when WS connected, yellow `polling` badge with interval, gray `stale` badge when >2× interval, last-updated timer, localized strings in all 3 locales; verify component tests with fake timers and e2e WS-drop/stale/recovery scenarios; update matrix row `LL-SR-001`.
- [x] 5.3 Persist paused detail state across reload, render pause watermark even without a snapshot, issue no WS/REST host requests while paused, and resume on mode change; verify vitest fake-timer tests (no requests while paused, resume after change) and e2e reload-while-paused; update matrix row `LL-SR-002`.
- [x] 5.4 Implement portal loading skeleton, empty state with illustration + config-help CTA, error state with Retry, detail loading/unknown-host error + Retry/back link, request race guards, and `ErrorBoundary.vue` wrapping `<router-view>` with localized fallback + Retry; verify component/e2e tests for loading/empty/error/success/CLS sizing and injected render throw isolating the failed subtree; update matrix rows `LL-SR-004`, `ch1 SR-001`/`SR-002`/`SR-003`.

## 6. Event lifecycle and acknowledge

- [x] 6.1 Backend: add monotonic event `id` and alert-recovery linkage (`data.alert_id`) in `backend/events.py`; add pytest tests for unique ids, alert/recovery pairing, and unchanged existing event payload fields.
- [x] 6.2 Frontend: add `eventLifecycle.js`, ack persistence (`llamalens.eventAck.<hostId>`), and EventFeed status/start/duration/Acknowledge UI with distinct acknowledged/resolved styles and localized strings; verify unit tests for lifecycle/duration/ack persistence/pruning and e2e acknowledge+reload+recovery flow; update matrix row `LL-SR-003`.

## 7. Rendering performance and load budget

- [x] 7.1 Optimize `TrendChart.vue` and `GaugeCard.vue` to build option once and apply per-tick data-only `setOption` calls with `lazyUpdate: true`, rebuilding only on structural/theme changes; verify vitest spies assert per-tick calls contain only series data and `lazyUpdate`, and chart snapshots/visuals remain unchanged.
- [x] 7.2 Move sparkline/chart history out of deep reactivity (`historyStore`/`markRaw`/`shallowRef` ring buffers) and expose only last value/summary/revision; add tail-only sparkline memo; verify unit tests assert raw history is not reactive, reactive dependency count stays constant as samples grow, and unchanged sample triggers no render; update matrix row `LL-PH-002`.
- [x] 7.3 Implement the 50-host × 80-metrics 1s WebSocket load harness with FPS/CPU/render-time/memory metrics and budget assertions (`test:load`, configurable duration default 600s); run a smoke pass (e.g. 30–60s) to verify metrics and failure path, and update matrix row `LL-TC-002`/`ch1 PH-001` with the command and results.
- [x] 7.4 Measure chart CPU baseline vs after 7.1 in the harness and record ≥30% reduction evidence in `docs/dashboard-visual-review.md` and the change QA record; verify the profiling script/command reproduces the comparison; update matrix row `LL-PH-001`.

## 8. Security and container runtime

- [x] 8.1 Add `frontend/scripts/check-secrets.mjs` (`npm run check:secrets`) scanning built `frontend/dist` for private keys/credential/secret patterns and configured `.env` values (without logging secrets), with a seeded failure test; add backend tests asserting portal/overview/ws/`/api/health`/`/api/stats` payloads contain no SSH password/key/command/secret fields; verify `npm run build && npm run check:secrets` passes and `pytest` tests pass; update matrix row `LL-SP-001`/`ch1 SP-001`/`SP-002`.
- [x] 8.2 Update `Dockerfile` to run as non-root uid 10001 with owned `/app`, `/app/logs`, `/app/data`, and update `docker-compose.yml` (read-only config/.env already; named log/data volumes or documented ownership; non-root healthcheck); verify `docker build -t llamalens:test .` and `docker run --rm llamalens:test id` show non-zero UID and a compose healthcheck passes if Docker is available; update matrix row `LL-SP-002`.

## 9. Localization and locale-aware formatting

- [x] 9.1 Add `frontend/src/format.js` with Intl-based number/percent/unit/date/time formatters bound to the active locale; delegate `utils.js` (`fmtNum`, `fmtTimeShort`, `fmtClock`) to it; verify unit tests assert RU `42,1 tok/s` vs EN `42.1 tok/s` and locale-formatted timestamps.
- [x] 9.2 Sweep UI literals and user-visible `toFixed()` calls to `t()`/format helpers, localize all ECharts titles/legend/axis/tooltip/time formatters and remaining literals (`Slot`, `Prompt tokens`, series names), and add missing keys to en/ru/zh; verify an e2e/locale test switches EN↔RU↔ZH on both views with no foreign-language labels, `npm run check:locales` passes, and long/pseudo-localized strings do not break layout; update matrix rows `LL-I18-001`/`LL-I18-002` and `ch1 I18-001`.

## 10. Threshold parity and source trust

- [x] 10.1 Add per-host source badge to HostCard (SSH + HTTP acquisition paths, degraded state, polling interval/stale freshness) with `data-source` attribute and localized labels; verify component/e2e tests for both-sources, polling interval change, degraded and recovery; update matrix rows `LL-TR-001` and `ch1 DH-001`.
- [x] 10.2 Backend: expose resolved `thresholds` and `inverted_metrics` in snapshot, portal summary, and new `GET /api/thresholds`; add pytest tests asserting per-host overrides and MTP inverted representation; verify backend suite passes.
- [x] 10.3 Frontend: consume resolved thresholds in HostCard/LlamaStateCard/HostDetailView gauge zones and remove hardcoded 80/90/65/80 comparisons; verify component tests with non-default thresholds produce matching levels/colors for both metric and inverted metric.
- [x] 10.4 CLI: add `--panel-url`/`--host-id` threshold fetching and make `EvaluateAlerts`/world use configurable thresholds; add Go httptest and shared fixture parity tests (`backend/tests/fixtures/thresholds_parity.json`) consumed by both pytest and Go tests; verify `cd cli && go test ./...` and `python3 -m pytest backend/tests -q` pass; update matrix row `LL-TR-002`.

## 11. Visual regression suite, CI, docs, and final control

- [x] 11.1 Complete Playwright visual baselines for portal + host detail across all 9 themes on desktop and mobile, plus state snapshots (loading/empty/error/success/paused/offline) and axe checks; verify `npm run test:visual` and `npm run test:a11y` pass, a deliberate style tweak produces a diff failure, and update matrix rows `LL-TC-001`/`ch1 TC-001`/`TC-002`.
- [x] 11.2 Add `.github/workflows/visual-quality.yml` running frontend unit, locale parity, build, `check:tokens`, `check:secrets`, e2e visual/a11y, backend pytest, Go tests, and the load job (with duration strategy/artifacts); verify workflow YAML parses and every referenced npm/python/go script exists and runs locally; update `AGENTS.md` CI note.
- [x] 11.3 Write/refresh `docs/dashboard-visual-review.md` final statuses/evidence for every ch1/ch2 ID, add `CHANGELOG.md` entry, and ensure no item is marked fixed without linked test/command/QA evidence; verify the ID-coverage check still reports every ch1/ch2 ID present and all statuses have evidence or explicit waiver.
- [x] 11.4 Final verification: run frontend `npm test`, `npm run check:locales`, `npm run build`, `npm run test:e2e`, `npm run test:a11y`, `npm run test:visual`, `npm run check:tokens`, `npm run check:secrets`, backend `python3 -m pytest backend/tests -q`, CLI `go test ./...`, and the 10-minute load run; record commands/exit statuses and outputs in the change QA record, then re-check matrix consistency.

## Workflow follow-up

- Dispatch independent workstreams with disjoint write scopes where practical; keep commits atomic per task or tightly coupled task pair.
- Run the final review/oracle pass after implementation waves; return findings to the implementer before archiving.
- Archive the change with `openspec archive dashboard-visual-review` after review and QA pass.
