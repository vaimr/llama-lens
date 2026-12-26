# QA — unified-dashboard-design (task 5.2)

## Environment constraint (honest status)

Live-host manual QA against a real basalt server and a real llama.cpp server
**could not be performed from the build environment**: the only configured host
in `config/hosts.yaml` (`ai.lan`) is unreachable by DNS from here
(`getent hosts ai.lan` fails, `curl http://ai.lan:8080/health` → `000`), and no
basalt host is configured. What *was* verified instead:

- Full backend suite (`python3 -m pytest backend/tests -q`) — 135 passed,
  including cold paths for both backends (normalized basalt cached tokens,
  overview additive keys, stats).
- Frontend component/unit suite (`cd frontend && npm test`) — 37 passed,
  covering all 10 matrix rows on synthetic snapshots for both backend shapes.
- Production build (`cd frontend && npm run build`) — exit 0.
- Locale parity (`cd frontend && npm run check:locales`) — 291 keys present in
  en, ru, zh.

**Outstanding before release (manual, on real hosts):** open the host detail
page on one basalt host and one llama.cpp host and check the matrix rows below
visually (figures must match source data; no fabricated values).

## Portability matrix checklist

| # | Element | Automated evidence (synthetic both-backend data) | Live basalt host | Live llama.cpp host |
|---|---------|---------------------------------------------------|------------------|---------------------|
| 1 | Hero qualifiers | `presentation.test.js` (en/ru/zh, idle host, log vs API window, missing slots); `presentation.js::composeSpeedQualifiers`; always rendered | not run (no host) | not run (no host) |
| 2 | Heat coloring | `presentation.test.js` (ratio mapping, idle/unknown → plain, contrast ≥3 across all 9 themes); backend `test_overview_additive.py` session-best | not run | not run |
| 3 | Micro-charts | `presentation.test.js` (60s slice, timestamp memo skip, hover value+age); 1Hz render-skip via `createSparkMemo` | not run | not run |
| 4 | Stacked context bar | `slotTable.test.js` (present/absent cached never zero-filled, identical bar for equal backend data); `test_basalt_cached_tokens.py` | not run | not run |
| 5 | Spec detail | `slotTable.test.js` (position histogram + tokens/step when fields present, no-draft view unchanged, aggregate MTP untouched) | not run | not run |
| 6 | Footer ticker + totals | `detailFooter.test.js` (three ticker states, totals from `stats`, hidden when absent); `test_overview_stats.py` | not run | not run |
| 7 | Keyboard layer | `keyboard.test.js` (j/k selection, bounds, input/textarea/contenteditable guard, hint chip) | not run | not run |
| 8 | Data-source badge | `llamaStateCard.test.js` (log / API / fallback on both backend types × en/ru/zh) | not run | not run |
| 9 | Clipboard fallback | `copyButton.test.js` (Clipboard API, reject → textarea+execCommand, localized copied feedback, controls on model path + task id) | manual plain-HTTP copy not run | manual plain-HTTP copy not run |
| 10 | Locale parity | `npm run check:locales` → 291 keys present in en, ru, zh | n/a (frontend-only) | n/a (frontend-only) |

## Degradation rules observed in tests

- No fabricated figures: unknown `n_prompt_tokens_cache` hides the cached
  segment instead of rendering 0; no draft fields → no histogram/tokens-per-step;
  idle/unknown speeds → plain text color, not a heat color; absent `stats` →
  totals strip hidden; absent events → placeholder, not an empty ticker line.
- Never-degrade rows (1, 2 idle, 6 empty, 7, 9, 10) render on an idle host.
