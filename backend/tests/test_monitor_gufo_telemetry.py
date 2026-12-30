"""TDD для gufo /metrics-телеметрии и серии mtp_acceptance
(add-gufo-support, tasks 3.2/3.3, designs D4/D5/D6).

Фикстуры — живой захват gufo 0.45.0 /metrics (backend/tests/fixtures/gufo/
metrics.txt, metrics_malformed.txt).

Покрытие:
- курация D5 из живого тела: spec/prefix_cache/kv_usage/requests/
  n_tokens_max/device_lost/preemptions/finished/latency (mean = sum/count)/
  totals — точные значения;
- телеметрия видна в снапшоте как additive llama.telemetry == {"gufo": ...};
- изоляция сбоев slow-цикла (D6): отказ /metrics сохраняет телеметрию и
  модель из /props; отказ /props — телеметрия всё равно обновляется;
-畸形 тело /metrics: предыдущая/пустая телеметрия, без исключения;
- mtp_acceptance: дельта 47/50 → 0.94 в ring; первый образец — только база;
  нулевой рост proposed — разрыв (без пуша); убывание счётчиков (рестарт) —
  ре-база без пуша; отсутствие семейства — без пуша;
- ring передаётся поллеру монитором (явный gufo).

Запуск из корня репозитория:
    python -m pytest backend/tests/test_monitor_gufo_telemetry.py -q
"""
import asyncio
import json
from pathlib import Path

from backend.config import (GlobalConfig, HostConfig, LlamaCfg, LogCfg,
                            SshCfg)
from backend.monitor import HostMonitor

FIXTURES = Path(__file__).parent / "fixtures" / "gufo"


def _fixture_text(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


def _metrics_body(proposed, accepted, rounds=0):
    """Минимальное тело /metrics с парой spec-счётчиков."""
    return ("# TYPE llamacpp:spec_decode_num_drafts_total counter\n"
            "llamacpp:spec_decode_num_drafts_total %d\n"
            "# TYPE llamacpp:spec_decode_num_draft_tokens_total counter\n"
            "llamacpp:spec_decode_num_draft_tokens_total %d\n"
            "# TYPE llamacpp:spec_decode_num_accepted_tokens_total counter\n"
            "llamacpp:spec_decode_num_accepted_tokens_total %d\n"
            % (rounds, proposed, accepted))


class _Text:
    def __init__(self, text):
        self.text = text


class _FakeResp:
    def __init__(self, payload=None, status=200, text=None):
        self._payload = payload
        self.status_code = status
        self.text = text

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, routes, calls=None):
        self.routes = dict(routes)
        self.calls = [] if calls is None else calls

    async def get(self, url):
        self.calls.append(url)
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        if isinstance(r, _Text):
            return _FakeResp(text=r.text)
        return _FakeResp(r)

    async def aclose(self):
        pass


def _monitor(backend="gufo"):
    cfg = HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )
    return HostMonitor(cfg, GlobalConfig())


def _slow(m, routes, now=1000.0):
    m.llama._client = _FakeClient(routes)
    asyncio.run(m.llama._poll_slow(now))


# ---------------------------------------------------------------------------
# Курация D5 из живого тела (spec: Telemetry populated on slow cycle)
# ---------------------------------------------------------------------------
def test_gufo_telemetry_curated_from_live_fixture():
    m = _monitor()
    with open(FIXTURES / "props.json", encoding="utf-8") as f:
        props = json.load(f)
    with open(FIXTURES / "v1_models.json", encoding="utf-8") as f:
        v1 = json.load(f)
    _slow(m, {"/props": props, "/v1/models": v1,
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    t = m.snapshot()["llama"]["telemetry"]
    assert set(t.keys()) == {"gufo"}
    g = t["gufo"]
    # spec-декодинг: живые счётчики 349/1105/999
    assert g["spec"] == {"rounds": 349, "proposed": 1105, "accepted": 999}
    # prefix cache
    assert g["prefix_cache"] == {"queries": 4943475, "hits": 4796841}
    # KV usage (gauge, значение 0 — семейство присутствовало → ключ есть)
    assert g["kv_usage"] == 0.0
    # очередь
    assert g["requests"] == {"processing": 0, "deferred": 0}
    # крупнейший наблюдаемый контекст
    assert g["n_tokens_max"] == 144436
    # health-счётчики
    assert g["device_lost"] == 0
    assert g["preemptions"] == 0
    # успешные запросы по finish reason (labels)
    assert g["finished"] == {"stop": 46, "length": 1}
    # средние задержки = sum/count
    assert g["latency"]["ttft_s"] == 119.41525598099996 / 47
    assert g["latency"]["itl_s"] == 1364.2528371479937 / 24816
    assert g["latency"]["e2e_s"] == 1484.2514759859998 / 47
    assert g["latency"]["queue_s"] == 7.2298946279999985 / 47
    # итоги токенов
    assert g["totals"] == {"prompt": 146634, "cached": 4796841, "predicted": 24863}


def test_gufo_telemetry_shape_exact_keys():
    """Точный набор ключей curated-словаря (контракт фронтенд-лейна)."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    g = m.snapshot()["llama"]["telemetry"]["gufo"]
    assert set(g.keys()) == {"spec", "prefix_cache", "kv_usage", "requests",
                             "n_tokens_max", "device_lost", "preemptions",
                             "finished", "latency", "totals"}


def test_gufo_telemetry_empty_when_no_families():
    """Пустое/мусорное тело → телеметрия не заполняется (остаётся {})."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text("completely unrelated text\n")})
    assert m.llama.state["telemetry"] == {}


# ---------------------------------------------------------------------------
# Изоляция сбоев slow-цикла (D6, spec: Malformed metrics tolerated)
# ---------------------------------------------------------------------------
def test_gufo_metrics_failure_keeps_previous_and_model():
    m = _monitor()
    with open(FIXTURES / "props.json", encoding="utf-8") as f:
        props = json.load(f)
    _slow(m, {"/props": props, "/v1/models": {"data": []},
              "/metrics": _Text(_fixture_text("metrics.txt"))}, now=1000.0)
    prev_telemetry = m.llama.state["telemetry"]
    prev_model = dict(m.llama.state["model"])
    assert prev_telemetry  # телеметрия есть

    # следующий slow-цикл: /metrics упал
    _slow(m, {"/props": props, "/v1/models": {"data": []},
              "/metrics": RuntimeError("connection reset")}, now=1030.0)
    assert m.llama.state["telemetry"] == prev_telemetry  # предыдущая сохранена
    assert m.llama.state["model"] == prev_model           # модель не очищена


def test_gufo_props_failure_keeps_telemetry():
    """Обратная изоляция: /props упал → /metrics всё равно обновляет."""
    m = _monitor()
    _slow(m, {"/props": RuntimeError("down"), "/v1/models": {"data": []},
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    assert "gufo" in m.llama.state["telemetry"]


def test_gufo_malformed_metrics_body_tolerated():
    """畸形 тело → предыдущая/пустая телеметрия, /props не задет, без краша."""
    m = _monitor()
    _slow(m, {"/props": RuntimeError("down"), "/v1/models": {"data": []},
              "/metrics": _Text("garbage\x00\xff not prometheus at all\n")})
    assert m.llama.state["telemetry"] == {}  # пусто, но не падение

    # partially-malformed фикстура: валидные семейства куратор skips мусор
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_fixture_text("metrics_malformed.txt"))},
          now=1030.0)
    g = m.llama.state["telemetry"]["gufo"]
    assert g["device_lost"] == 0
    assert g["finished"] == {"stop": 46, "length": 1}
    assert "kv_usage" not in g  # семейство отсутствовало (строка дефектная)


def test_gufo_metrics_non_2xx_keeps_previous():
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    prev = m.llama.state["telemetry"]

    class _Resp503:
        status_code = 503
        text = "should not be parsed"

        def raise_for_status(self):
            raise RuntimeError("HTTP 503")

        def json(self):
            raise AssertionError("не должен вызываться")

    class _Client503(_FakeClient):
        async def get(self, url):
            self.calls.append(url)
            if url.endswith("/metrics"):
                return _Resp503()
            return _FakeResp(self.routes.get(url))

    m.llama._client = _Client503({})
    asyncio.run(m.llama._poll_slow(1030.0))
    assert m.llama.state["telemetry"] == prev


# ---------------------------------------------------------------------------
# mtp_acceptance из дельт счётчиков (task 3.3, design D4)
# ---------------------------------------------------------------------------
def test_mtp_push_from_counter_deltas_47_50():
    """Дельта proposed 50 / accepted 47 → 0.94 в ring."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(100, 90))}, now=1000.0)
    assert m.ring_llama.get("mtp_acceptance") == []  # первый образец — база
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(150, 137))}, now=1030.0)
    pts = m.ring_llama.get("mtp_acceptance")
    assert pts == [(1030.0, 0.94)]


def test_mtp_no_growth_no_push():
    """Proposed не растёт → разрыв, а не ложный ноль."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(100, 90))}, now=1000.0)
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(100, 90))}, now=1030.0)
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(100, 95))}, now=1060.0)
    assert m.ring_llama.get("mtp_acceptance") == []


def test_mtp_counter_reset_rebaselines_without_push():
    """Убывание счётчиков (рестарт сервера) → ре-база без пуша."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(100, 90))}, now=1000.0)
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(50, 40))}, now=1030.0)  # рестарт
    assert m.ring_llama.get("mtp_acceptance") == []
    # после ре-базы нормальная дельта снова пушится
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text(_metrics_body(80, 60))}, now=1060.0)
    assert m.ring_llama.get("mtp_acceptance") == [(1060.0, 0.6667)]


def test_mtp_no_spec_families_no_push():
    """Семейства spec-счётчиков отсутствуют → без пуша и без базы."""
    m = _monitor()
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text("gufo_device_lost_total 0\n")}, now=1000.0)
    _slow(m, {"/props": {}, "/v1/models": {"data": []},
              "/metrics": _Text("gufo_device_lost_total 5\n")}, now=1030.0)
    assert m.ring_llama.get("mtp_acceptance") == []


def test_gufo_poller_receives_ring_from_monitor():
    """Монитор передаёт ring_llama gufo-поллеру (иначе пушей не будет)."""
    m = _monitor()
    assert m.llama.ring is m.ring_llama