# Журнал решений (Decision Log)

## 2026-12-22 — Изменение: поддержка basalt alongside llama.cpp (/openspec-propose)

### D1. Инициализация OpenSpec root
- **Решение**: выполнить `openspec init --tools none --scope project`.
- **Причина**: в проекте не было OpenSpec root (`openspec list --json` → `root: null`), зарегистрированные сторы отсутствуют (`openspec store list --json` → `[]`). Пользователь явно вызвал workflow /openspec-propose; инициализация — единственный путь, дающий артефакты в ожидаемом формате. Флаги `--tools none --scope project` — чтобы не трогать глобальные скиллы и не создавать конфиги AI-инструментов.
- **Альтернативы**: работать без OpenSpec (артефакты в docs/) — отклонено, т.к. пользователь явно запросил OpenSpec-workflow.

### D2. Источник истины по API basalt
- **Решение**: использовать живой бекенд `http://rtx:8080/` (basalt 0.10.0) как источник истины по контракту API; публичной документации нет.
- **Проверено**: `/health`, `/slots`, `/props`, `/metrics`, `/v1/models`, `/models`.

### D3. Ключевые факты контракта basalt (зафиксированы для design.md)
- `/health` → `{"status":"ok","service":"basalt","model":...,"max_context":...,"loaded":true,"loading":false,"images":true,"api_key":false}` — поле `service` служит детектором типа бекенда (у llama.cpp его нет).
- `/slots` → массив, структурно похож на llama.cpp, но с расширениями: `tok_s`, `ctx_used`, `generated`, `max_tokens`, `prompt_tokens`, `prefill_done`, `reused`, `ttft_s`, `started`, `path`, `prompt_ms`, `draft_len`, `drafts_offered`, `drafts_accepted`, `accept_pos[]`, `accept_hist[]`, `hit{vram,peer,cpu,lookups_s,peer_s,ram_s}`, `state` ("idle"/...), `is_processing`.
- `/metrics` → `engine` (статика: model, version, quant, kv, slots), `live` (state, tok_s, phase, slots.active/total, kv.used_tokens/capacity_tokens), `requests[]` (журнал: decode_tok_s, hit_rate, ttft_s, draft_len, drafts_*), `best`, `history` (временные ряды tok_s/prefill/gpus), `hardware` (GPU util/mem/temp/power, CPU, RAM, disk), `hardware_static`, `models[]`, `totals`, `conversation`, `gaps`, `experts_map` (огромные массивы — не поллить часто).
- `/props` → `total_slots`, `model_alias`, `build_info`, `basalt.capabilities[]`.
- `/v1/models` и `/models` → список моделей со статусом loaded/asleep.

### D4. Границы изменения (scope)
- **Решение**: basalt — второй тип inference-бекенда в дашборде. Детект по `service` в `/health`; поведение llama.cpp не меняется. Поля слотов basalt маппятся на существующие метрики дашборда (контекст, tok/s, статус слотов); basalt-специфичные метрики (принятие спекулятивных черновиков, hit-rate кэша) добавляются как новое отображение, без слома текущих карточек.
- **Обоснование**: пользователь просит «поддержку basalt помимо llamacpp» — паритет базового мониторинга + доступ к уникальным метрикам basalt; это разумный default без уточняющих вопросов (правило диспетчера).

### D5. Язык артефактов
- **Решение**: артефакты OpenSpec (proposal/specs/design/tasks) — на английском (конвенция репозитория: AGENTS.md и код на английском, шаблоны схемы на английском). Журнал решений — на русском (язык пользователя).

## 2026-12-22 — Реализация: add-basalt-support (/openspec-apply-change)

### D6. Декомпозиция на волны исполнения
- **Решение**: 16 задач разбиты на 3 волны. Волна 1 (параллельно, без пересечения файлов): конфиг (1.1–1.2) ∥ BasaltPoller (2.1–2.5) ∥ фронтенд (4.1–4.3). Волна 2: wiring монитора/API (3.1–3.3) + CHANGELOG (5.1) — зависит от поля конфига и.poller'а. Волна 3: live-проверка против rtx:8080 (6.1) + регрессия (6.2).
- **Причина**: минимизация простоев при отсутствии файковых конфликтов; monitor.py зависит от обоих волн-1 результатов.
- **Проверено перед стартом**: `http://rtx:8080/health` отвечает `"service":"basalt"` (фикстуры можно писать с живого инстанса); pytest 9.2.0, node 24.24 доступны; git-дерево чистое (ветка main).

### D7. Владение tasks.md и коммитами
- **Решение**: чекбоксы в `openspec/changes/add-basalt-support/tasks.md` обновляет только диспетчер — после верификации результата каждого агента. Агенты tasks.md не трогают. Коммиты — атомарные, по группам задач (конфиг / poller / монитор / фронтенд / changelog / верификация), выполняет диспетчер последовательно после верификации; агенты не коммитят.
- **Причина**: три параллельных агента не должны конфликтовать на одном файле чек-листов и на git-индексе; workflow-follow-up tasks.md явно предписывает атомарные коммиты на задачу.

### D8. Тестовая стратегия в волне 1
- **Решение**: каждый агент гоняет только свои тест-файлы (+ существующие test_stats.py/test_api_stats.py для poller'а как регрессию). Полный прогон `python -m pytest backend/tests/` — в волнах 2–3 после слияния всех файлов.
- **Причина**: параллельные записи тест-файлов давали бы ложные RED/GREEN при общих прогонах.

### D9. Верификация рендера 4.3
- **Решение**: агент фронтенда реализует 4.1–4.3 и верифицирует build + паритет локалей + (при наличии browser-тулинга) рендер синтетического basalt-снапшота в degraded-режиме. Если browser-тулинг недоступен — визуальная проверка переносится в волну 3 (live-стенд против rtx:8080); задача 4.3 не отмечается выполненной до подтверждения рендера.
- **Причина**: в репозитории нет фронтенд-тест-инфраструктуры (только Go-тесты); вводить vitest — scope creep.

### D10. Исследование собственного дашборда basalt (hint от пользователя)
- **Решение**: параллельно с волной 1 запущен research-агент: изучает web-дашборд и методы сбора статистики живого инстанса `http://rtx:8080/` (эндпоинты, cadence, SSE/WS, поля вне текущего скоупа) → отчёт `docs/research-basalt-dashboard.md`.
- **Границы**: исследование НЕ расширяет scope текущего изменения (design D7: `/metrics` не поллить; engine-телеметрия — будущий change по open questions). Находки будут оформлены как кандидаты в будущий change; решение о включении — за пользователем после отчёта.
- **Причина**: пользователь явно предложил «подсмотреть новшества и методы сбора статистики» в дашборде basalt.

### D11. Верификация задачи 1.1–1.2 (config)
- **Решение**: принять работу config-агента. Независимо перепроверено диспетчером: pytest `backend/tests/test_config_backend.py` → 5 passed; `yaml.safe_load(config/hosts.example.yaml)` → OK; diff `config.py` следует паттерну `_build_log` (lowercase + ValueError), Python 3.9-совместим; AGENTS.md обновлён (строка `llama.backend` + guidance по mtp-порогам для basalt).
- **Замечание**: AGENTS.md находится в `.gitignore` (строка 22) — правки остаются на диске незакоммиченными; это поведение репозитория по умолчанию, не дефект задачи.

### D12. Браузер доступен для визуальной верификации
- **Решение**: пользователь подтвердил доступ к браузеру в среде исполнения. Верификация рендера задачи 4.3 (degraded-режим live-task карточки на basalt-снапшоте) и live-проверка волны 3 (дашборд против `http://rtx:8080/`) выполняются через браузерную автоматизацию, а не только curl/API-уровнем.
- **Причина**: сообщение пользователя «браузер тебе также доступен»; усиливает верификацию сверх тестов и сборки.

### D13. Принято отклонение юнита `mtp_acceptance` (доля 0–1, не проценты)
- **Контекст**: текст задач 2.4/design D4 говорит пушить `drafts_accepted/drafts_offered*100`; агент BasaltPoller пушит долю 0–1 (`round(acc, 4)`).
- **Решение**: отклонение ПРИНЯТО после независимой верификации диспетчера: все потребители умножают на 100 — `alerts.py:66` (`acceptance*100.0` против inverted-порогов warn 80 / danger 65), `HostDetailView.vue` (sparkline/chart/tooltip ×100), `log_poller.py` уже пушит доли. Пуш процентов удвоил бы шкалу (0–10000) и молча сломал inverted-алерт mtp. Контракт системы: все значения mtp.acceptance — доли 0–1.
- **Следствие для волны 2**: synthesized `mtp.acceptance` в log-state также обязан быть долей 0–1.

### D14. Research-находки по дашборду basalt — кандидаты в будущий change
- **Решение**: отчёт `docs/research-basalt-dashboard.md` (297 строк, 36 GET-запросов к живому инстансу) зафиксирован как вход для БУДУЩЕГО изменения; scope текущего change не расширяется.
- **Ключевые находки**: (1) премиса D7 «/metrics — сотни КБ» устарела: сейчас 25 KB JSON / 19 KB в Prometheus-формате (`/metrics?format=prometheus`, 50 семейств метрик incl. per-position draft acceptance, TTFT/queue-гистограммы, KV cache, preemption); (2) `/v1/status` — богатый дешёвый эндпоинт (concurrency, context, vision, structured_output); (3) `/api/state/stream` — SSE-подобный стрим ~26 KB/кадр ~1/сек (слоты+телеметрия, дублирует /slots); (4) basalt ПОСТАВЛЯЕТСЯ с публичной документацией (`/api/docs/search`, `/api/docs/read`; упоминание github.com/jesdga95/basalt) — премиса «no public docs» неверна; (5) `totals`/`best`/`conversation`/`gaps` — engine-телеметрия для будущих изменений.
- **Причина**: пользователь просил «подсмотреть новшества и методы сбора статистики» в дашборде; решения о внедрении — за пользователем после отчёта.

### D15. Фикс пред-существующего NameError в events.py:188
- **Контекст**: задача 2.3 (model-change event) упиралась в `NameError`: `data={"old": old, "new": new}` — переменная `new` не определена; падал КАЖДЫЙ `model_change` событие.
- **Решение**: минимальный фикс `new` → `model_path`. events.py не входил в запретный список агента; фикс необходим для корректности задачи 2.3 (верифицировано диспетчером по diff).

### D16. Приняты два отклонения задачи 3.3 (волна 2: monitor wiring)
- **`available=True` для basalt**: фронтендовый `LlamaStateCard` гейтит всё тело карточки по `log.available`. Задача 3.3 требует одновременно «degraded-бейдж может остаться» и «карточка показывает API-фазу/прогресс по D5» — на read-only фронтенде это взаимоисключающе. Решение агента ПРИНЯТО: синтез ставит `available=True`, чтобы карточка рендерила API-данные; побочный эффект — бейдж «Log Live» косметически неточен для basalt (данные API-производные, не из логов). Починка логики бейджа (одна строка) — фронтенд-правка вне scope волны 2 → кандидат в будущий change (вместе с находками D14).
- **`tg_3s_tps` наряду с `tg_tps`**: задача 3.3 называет только `tg_tps`, но карточка декодирования показывает `tg_3s_tps` и использует его для ETA (`genEta`); без него карточка показывает «—» и без ETA. Оба поля ← `tok_s` (суперсет формулировки задачи, необходим для рендера по D5). ПРИНЯТО.
- **Верификация диспетчера**: независимый полный pytest → **102 passed** (база 65 + 37 новых: detection 11, backend_type 9, synthesis 17); review diff monitor.py/api.py/events.py соответствует D1/D2/D4/D5/D13; `alerts.py` НЕ изменён (подтверждено git status); Python 3.9-совместимо; reconciliation double-push `ctx_used` (D4): tick пропускает свой пуш при basalt online, пишет None-разрыв при offline, llamacpp не тронут.

### D17. Декомпозиция на эпики покрыта структурой OpenSpec
- **Контекст**: monitor-агент отметил, что пайплайн предписывает декомпозицию в `docs/epics/`.
- **Решение**: отдельные epic-файлы ретроактивно НЕ создавать: волны `tasks.md` + решение D6 уже выполняют роль декомпозиции (16 атомарных задач → 3 волны → агентам), реализация на момент решения — 14/16. Ретроактивный epic-док был бы bookkeeping-артефактом без потребителя.

### D18. Верификация волны 3 принята (задачи 6.1–6.2)
- **6.1 (live E2E)**: бэкенд поднят против живого basalt `http://rtx:8080/` (временный конфиг, порт 8123). `/api/health` → `backend_type: "basalt"`; overview → слоты с `hit`/`drafts_offered`/`drafts_accepted`/`ttft_s`, синтезированный `llama.log` (available=True, state phase/tg_tps, mtp доля 0–1, context); history → `ctx_used` 104 non-null точки (48412→68432), `mtp_acceptance` 85 non-null точек (разрыв ринга в 19 точек = циклы без draft'ов, D4). Браузерная проверка (D12): портал и деталь — бейдж basalt, live-task карточка с API-данными, слот-экстры (Draft Acceptance, Cache Hit, TTFT). Инвертированный mtp-алерт сработал из синтезированного значения — `alerts.py` не тронут и работает. Доказательства: `docs/verification-wave3.md`. Среда восстановлена: hosts.yaml md5 `e77a5b162784eb26a1f418443dd5dda9` сверен с бэкапом, порт 8123 свободен, worktree-остатков нет.
- **6.2 (регрессия)**: pytest **102 passed**; shape-diff payload'ов против дореформенного baseline `6728ea9` (одинаковые llama.cpp-входы в обоих деревьях) — ТОЛЬКО аддитивные ключи `backend_type` (snapshot `llama` dict, portal entry, /api/health entry, event data), удалений/переименований нет; `npm run build` GREEN (exit 0); имена и логика переходов `llama_up`/`llama_down` сохранены.
- **Разъяснение счётчика тестов** (note регресс-агента — не противоречие): «baseline 65» = 29 тестов дореформенного baseline (`6728ea9`) + 36 тестов волны 1 (config 5 + poller 31); волна 2 добавила 37 → итого 102. Регресс-агент сравнивал с 29 (истинный pre-change baseline) — оба счёта верны в своих отсчётах.
- **Артефакты, зафиксированные как кандидаты будущего change** (не блокеры): (1) `prompt_speed` завышен для кэшированных промптов (313k–476k t/s) — принятое развитие D3 (нет счётчика processed tokens, `prompt_ms` мал); (2) бейдж «Log Live» косметически неточен для basalt (D16).
- **Решение**: чекбоксы 6.1–6.2 отмечены, доказательства закоммичены. Финальный гейт перед отчётом о завершении — ревью @oracle (SOLID / соответствие ТЗ / AI-шлак); при замечаниях — возврат на фикс.

### D19. Финальный гейт (@oracle) — APPROVED; findings #1–#2 исправлены, #3–#7 отложены; изменение заархивировано
- **Вердикт**: APPROVED. Oracle независимо перепроверил: 102 теста (свежий venv), `npm run build` GREEN, паритет локалей en/ru/zh 266/266/266, Python 3.9 `ast.parse` чист; slop-scan чист; spec-trace по всем 6 группам задач подтверждён.
- **Исправлено перед архивацией** (коммиты `b7ae9bc` frontend, `e348837` backend):
  - **#1 (minor)**: `SlotTable.vue:30` рендерил cache-hit доли (0–1) через `fmtNum` → вводящий в заблуждение «vram 1 · peer 0 · cpu 0»; исправлено на `(p[1] * 100).toFixed(1) + '%'` по прецеденту `LlamaStateCard.vue:58/104`. Побочно: комментарий выше `hitParts` («token counts» → «0–1 fractions, rendered as %») — описывал сами фикс-данные.
  - **#2 (minor)**: `_base_url` триплицирован (`llama_api.py:24-28`, `basalt_api.py:29-33`, inline IPv6-логика в `monitor.py:44-49`); извлечён единый хелпер `backend/pollers/_url.py::base_url`, все три call-site обновлены; тело функции байт-идентично оригиналам (IPv6-поведение сохранено), `test_monitor_backend.py`-мок на base_url-строку проходит без правок.
- **Отложено** (не исправляется, осознанно):
  - **#3 (nit)**: структурная дубликация ~50 строк между pollers — принятый D2 trade-off; oracle явно отметил, что base class не требуется.
  - **#4 (nit)**: смешанноязычные комментарии (`basalt_api.py:155`, `:266`, `test_basalt_poller.py:165`) — косметика; не стоит diff-шума после гейта.
  - **#5 (nit)**: отсутствующий маппинг `n_prompt_tokens_cache` ← `reused` — не требуется спецификацией (D3 / задача 2.1); кандидат в будущий change (вместе с находками D14/D16/D18).
  - **#6 (info)**: `ring.last` для mtp не ограничен по времени — паритет с семантикой llama.cpp, действий не требует.
  - **#7 (info)**: пред-существующий неиспользуемый импорт `Optional` в `api.py` — вне scope изменения.
- **Спека-выравнивание**: дельта `basalt-metrics-polling` выровнена под контракт D13 (доля 0–1 вместо `*100`) до синка — коммит `4ab057f`.
- **Архивация**: `openspec archive add-basalt-support --yes` → изменение переехало в `openspec/changes/archive/2026-12-22-add-basalt-support`; 3 main-спеки созданы в `openspec/specs/` (12 требований: basalt-metrics-polling 6, basalt-dashboard-display 3, inference-backend-detection 3); структура проверена по sync-контракту (заголовки `# <capability> Specification`, Purpose дословно, без delta-заголовков); `openspec validate --specs` → 3 passed, 0 failed; `openspec list` → активных изменений нет. Коммит `47aa8cb`.
- **Итог**: изменение `add-basalt-support` завершено полностью — 16/16 задач, все гейты пройдены, спецификации засинканы в main-дерево.

### D20. Адаптивная детекция бекенда: сбой зонда больше не кэшируется (re-probe до definitive)
- **Контекст**: после исправления порта пользователем дашборд показывает модель, контекст и два слота, но числа в слотах пустые. Live-проверка на тест-стенде (порт 8123, временный конфиг): Test A — `auto` против живого basalt (rtx:8080) — BasaltPoller, все числа на месте (gen 251.6 t/s, MTP 83.3%, Decoded 630, ctx 46.2%; браузерная проверка: обе slot-карточки полные, бейдж `basalt`). Test B — принудительный `backend: llamacpp` против basalt — ТОЧНОЕ воспроизведение симптомов пользователя: бейдж `llama.cpp`, модель/n_ctx/число слотов парсятся (в basalt `/slots` есть `id`, `n_ctx`, сырые поля проходят насквозь), но Decoded/Prompt tokens/Speed/Context/MTP пустые или нулевые. Диагноз: зонд `/health` на старте дашборда не прошёл (сервер загружен/поднимался), старый код кэшировал llamacpp-фолбэк НАВСЕГДА — хост залип на llama.cpp-парсере.
- **Фикс** (агент Sisyphus-Junior, TDD, коммит `eabcb98`): `detect_backend_type` → `Optional[str]` (сбой = `None`, не кэшируется); временный LlamaPoller продолжает работать; фоновый цикл повторяет зонд каждые `llama.slow_interval` до definitive-ответа (анти-спам: первый сбой + каждый 10-й); на `basalt` — hot-swap на BasaltPoller (старый таск остановлен и дожидается, без утечек); `stop()` сначала гасит re-probe. Payload при нерезолвнутом типе рапортит `backend_type: "llamacpp"` (никогда `None`). Явная конфигурация и definitive-ответ — поведение без изменений.
- **Верификация**: pytest **107 passed** (102 база + 5 новых; 3 теста обновлены под новый контракт: `test_non_2xx_health_is_probe_failure_not_cached`, `test_probe_failure_keeps_interim_llamacpp_and_reprobes`, `test_auto_unresolved_backend_type_reports_interim_llamacpp` — последний пинил старый payload-контракт `None` и прямо противоречил новому); `openspec validate --specs` — 3/3; **live-демо** на фейк-сервере (503 первые 3.5s → basalt `/health`, slow_interval 2.0): цепочка логов `тип не определён → LlamaPoller 启动 → повторный зонд (попытка 1) → тип бекенда: basalt → BasaltPoller 启动` (~4s), `/api/health` → `reprobe-demo: backend_type "basalt"`; регрессия на живом basalt (хост `happy`) — BasaltPoller, `llama_online: true`. Тест-стенд восстановлен: hosts.yaml md5 `e77a5b162784eb26a1f418443dd5dda9`, порты 8123/8124 свободны.
- **Обход для пользователя** (до деплоя фикса): явно задать `llama.backend: basalt` хосту (зонд не нужен) либо перезапустить дашборд при доступном сервере. Проверка — бейдж: должен быть `basalt`, не `llama.cpp`.
- **Решение**: код + тесты + спека (`openspec/specs/inference-backend-detection/spec.md` — требование re-probe, сценарий «Probe failure retried until definitive») закоммичены атомарно (`eabcb98`); D20 + CHANGELOG — отдельный docs-коммит.

### D21. Секция конфига `basalt:` — нормализованный алиас `llama:`
- **Контекст**: D20 показал, что автодетекция может залипнуть на загруженном basalt-сервере (сбой зонда); обход — явный `llama.backend: basalt`. Отдельная секция `basalt:` читается лучше, исключает ошибочное значение `backend` и делает тип хоста явным на уровне конфига. Дизайн утверждён диспетчером; реализация делегирована агенту Sisyphus-Junior (TDD).
- **Решение**: `basalt:` — нормализованный алиас `llama:`: та же схема полей, парсится в тот же `LlamaCfg` с принудительным `backend="basalt"` (зонд `/health` не нужен); взаимно исключена с `llama:` (обе не-None → ValueError); ключ `backend` внутри `basalt:` → ValueError (тип задаётся именем секции); значение `None` (`llama: null`) считается отсутствием секции; `llama.backend` остаётся легаси/явным переопределением. `monitor.py`/поллеры/фронтенд не тронуты — `cfg.llama.backend == "basalt"` попадает в существующий definitive-путь. Побочный эффект: скаляр (не маппинг) в `llama:` теперь ValueError вместо AttributeError (по дизайну).
- **Реализация** (коммит `37da6af`): `_build_llama(d, force_backend=None)` + обработка секций в `_build_host` (взамоисключение, mapping-проверки); 9 новых тестов — 8 конфигных (все поля, дефолты, отказ `backend`, отказ совмещения, скаляр→ValueError ×2, `llama: null`+`basalt:`, регрессия без секции) + 1 monitor-интеграционный (yaml → `load_config` → `HostMonitor`: `_backend_type == "basalt"` сразу после `__init__`, `detect_backend_type` не вызывается, `BasaltPoller`, `_resolve_backend` идемпотентен). TDD: red (8 failed / 1 регресс-гард прошёл) → green.
- **Верификация**: pytest **116 passed** (107 база + 9); `openspec validate --specs` — 3/3 (требование «Configurable backend type per host» расширено + сценарии «Basalt config section selects basalt poller» и «Conflicting llama and basalt sections»); **live-смоук** (порт 8125, временный конфиг `basalt:` → rtx:8080): в логе `BasaltPoller 启动 rtx:8080` сразу, ноль строк зонда/детекции; `/api/health` → `llama_online: true, backend_type: "basalt"`; overview — живые данные (n_ctx 262144, 2 слота, gen 236 t/s, build_info basalt 0.10.0). Тест-стенд восстановлен: hosts.yaml md5 `e77a5b162784eb26a1f418443dd5dda9`, порт 8125 свободен.
- **Документы**: README ×3 (строка `basalt.*` в таблице hosts[]), `config/hosts.example.yaml` (закомментированный пример + правка комментария `backend`), AGENTS.md (gitignored), openspec-спека.
- **Решение**: код + тесты + спека закоммичены атомарно (`37da6af`); D21 + CHANGELOG — отдельный docs-коммит.

### D22. Исследование: source-каталог дашборда basalt — завершён; кандидаты переноса ранжированы
- **Контекст**: запрос пользователя — изучить родной дашборд basalt (v0.10.0, rtx:8080) и предложить дизайнерские решения/данные/способы отображения для переноса в llama-lens. Scope = предложение; реализация не начиналась.
- **Артефакты** (все в `docs/`): (1) `research-basalt-dashboard.md` — live браузерная инспекция (эндпоинты, payload'ы, скриншоты, дизайн-токены, структура monitor.js) — коммит `6801a67`; (2) `research/basalt-dashboard-catalog.md` (323 строки, 63 GitHub-пермалинка на `jesdga95/basalt@2556a56`) — source-каталог: структура репозитория, layout, метрики и их подача, визуальная система, взаимодействия/дата-флоу, distinctive-идеи, §7 — ранжированные кандидаты переноса; (3) `research.md` — индекс волны (эталонные проекты / UX-паттерны / архитектурные рекомендации). Исполнитель — @librarian (session `ses_d60a11a0bffe…`); репозиторий basalt оказался доступен.
- **Ключевые факты**: zero-dependency vanilla JS (13 скриптов, 942 строки CSS, Geist/Geist Mono, hand-rolled SVG/canvas без библиотек графиков); 10 локалей + RTL; данные — единый комбинированный snapshot через SSE-подобные fetch-фреймы (проверка ключей состояния каждые 100 мс, фреймы 1 с, ≤8 клиентов, реконнект → последний фрейм); view-lifecycle `start()/stop()` (поллинг только пока вид видим); signature-идеи — гексагональная expert-карта 576 ячеек с Poisson-искрыми, heat-окрашенные числа (stone→ember→gold, нормировка на session best), qualifier-дисциплина («last 2 s · all slots»), footer-тикер + pricing-диалог, гистограмма draft-acceptance по позициям + tokens/step, stacked-bar контекста (cached/read/generated).
- **Кандидаты переноса** (каталог §7, ранжированы по fit со стеком llama-lens): (1) qualifier-подписи под hero-числами; (2) heat-окраска живого tok/s; (3) 60-секундные микрографики с hover-ритдаутом; (4) footer-тикер логов + totals/pricing; (5) гистограмма draft-acceptance + tokens/step; (6) stacked-bar контекста; (7) view-lifecycle; (8) комбинированный snapshot-стрим; (9) keyboard-слой; (10) robustness-паттерны (two-click confirm, PENDING-скрытие полей, skip-unchanged redraw). НЕ переносимы as-is: гекс expert-карта (в llama.cpp нет per-expert routing-данных), Salty (нужен doc-search бэкенд), Bench-фикстуры.
- **Решение**: артефакты закоммичены; предложение доставлено пользователю. Реализация кандидатов — отдельная волна после выбора направления (или по команде «реализовать top-N»).