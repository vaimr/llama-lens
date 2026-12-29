"""TDD для жизненного цикла событий (OpenSpec task 6.1, backend/events.py).

Покрытие:
- каждый emitted-事件 получает монотонный аддитивный ключ `id` (с 1 на
  экземпляр детектора, никогда не переиспользуется);
- существующие поля события (ts/level/type/msg/data) не изменились;
- alert-событие запоминается по metric, recovery-событие
  (data.recovered=True) ссылается на активное alert-событие через
  data.alert_id; эскалация warn→danger перезаписывает сохранённый id
  (recovery ссылается на последний активный);
- базовая линия (первое наблюдение без эмита) не порождает孤立 recovery.

Часы управляемые: monkeypatch подменяет модуль `time` внутри backend.events.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_events_lifecycle.py -q
"""
import backend.events as events_mod
from backend.events import EventDetector


class _FakeTime:
    """Управляемые часы: replace модуля time внутри backend.events."""

    def __init__(self, t: float = 1000.0):
        self.t = t

    def time(self) -> float:
        return self.t

    def advance(self, dt: float) -> None:
        self.t += dt


def _detector(monkeypatch, t0: float = 1000.0):
    fake = _FakeTime(t0)
    monkeypatch.setattr(events_mod, "time", fake)
    return EventDetector(), fake


# ---------------------------------------------------------------------------
# Монотонные id
# ---------------------------------------------------------------------------
def test_ids_start_at_one_per_instance(monkeypatch):
    d1, _ = _detector(monkeypatch)
    d2, _ = _detector(monkeypatch)
    assert d1.emit(1.0, "info", "llama_up", "up")["id"] == 1
    # каждый экземпляр ведёт свой счётчик с 1
    assert d2.emit(1.0, "info", "llama_up", "up")["id"] == 1


def test_ids_unique_and_monotonic_across_emits(monkeypatch):
    d, _ = _detector(monkeypatch)
    d.emit(100.0, "info", "llama_up", "up", data={"model": "m"})          # id 1
    d.emit(None, "warn", "ssh_down", "down")                              # id 2
    d.set_llama_online(200.0, False)   # baseline: только фиксируется
    d.set_llama_online(300.0, True)    # llama_up (recovery)               # id 3
    d.set_ssh_connected(400.0, True)   # baseline: только фиксируется
    d.set_ssh_connected(500.0, False)  # ssh_down                          # id 4
    d.set_model(600.0, "/models/a.gguf")  # baseline: только фиксируется
    d.set_model(700.0, "/models/b.gguf")  # model_change                   # id 5
    d.llama_boot(800.0, "listening")   # llama_boot                        # id 6
    ids = [e["id"] for e in d.list(0)]
    assert ids == [1, 2, 3, 4, 5, 6]
    assert len(set(ids)) == len(ids)  # никогда не переиспользуются
    assert ids == sorted(ids) and all(i > 0 for i in ids)


# ---------------------------------------------------------------------------
# Поля события не изменились (additive только `id`)
# ---------------------------------------------------------------------------
def test_event_payload_fields_unchanged(monkeypatch):
    d, _ = _detector(monkeypatch)
    d.emit(123.5, "info", "llama_up", "llama 上线 · 模型 m", data={"model": "m"})
    e = d.events[0]
    assert set(e.keys()) == {"id", "ts", "level", "type", "msg", "data"}
    assert e["ts"] == 123.5
    assert e["level"] == "info"
    assert e["type"] == "llama_up"
    assert e["msg"] == "llama 上线 · 模型 m"
    assert e["data"] == {"model": "m"}


def test_emit_without_data_gets_empty_dict(monkeypatch):
    d, fake = _detector(monkeypatch)
    e = d.emit(None, "warn", "ssh_down", "SSH 断开")
    assert set(e.keys()) == {"id", "ts", "level", "type", "msg", "data"}
    assert e["data"] == {}
    assert e["ts"] == fake.t  # ts=None → time.time()


# ---------------------------------------------------------------------------
# Alert → recovery pairing через data.alert_id
# ---------------------------------------------------------------------------
def _cpu_alert(level, value, threshold):
    return {"metric": "cpu", "level": level, "value": value,
            "threshold": threshold}


def test_alert_then_recovery_paired_by_alert_id(monkeypatch):
    d, fake = _detector(monkeypatch)
    # базовая линия: первое наблюдение warn — только фиксируется, без события
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])
    assert len(d.events) == 0

    # переход warn→danger: эмится alert-событие
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])
    assert len(d.events) == 1
    alert_ev = d.events[0]
    assert alert_ev["type"] == "alert" and alert_ev["level"] == "danger"
    assert alert_ev["data"] == {
        "metric": "cpu", "value": 95.0, "op": ">=", "threshold": 90.0,
        "level": "danger", "recovered": False,
    }

    # метрика пропала из current → recovery ссылается на alert-событие
    fake.advance(60.0)
    d.check_alerts([])
    assert len(d.events) == 2
    rec_ev = d.events[1]
    assert rec_ev["type"] == "alert" and rec_ev["level"] == "info"
    data = rec_ev["data"]
    assert data["recovered"] is True
    assert data["alert_id"] == alert_ev["id"]
    # существующие ключи data сохранены без изменений
    assert data["metric"] == "cpu"
    assert data["value"] is None
    assert data["op"] is None
    assert data["threshold"] is None
    assert data["level"] == "info"
    assert set(data.keys()) == {"metric", "value", "op", "threshold",
                                "level", "recovered", "alert_id"}


def test_escalation_recovery_references_latest_alert_id(monkeypatch):
    d, fake = _detector(monkeypatch)
    # baseline warn (тихо), затем эскалация warn→danger: alert-событие #1
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])
    first_alert_id = d.events[0]["id"]
    assert d.events[0]["data"]["recovered"] is False

    # обратная деэскалация danger→warn: НОВОЕ alert-событие, id обновлён
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])
    assert len(d.events) == 2
    second_alert_id = d.events[1]["id"]
    assert second_alert_id != first_alert_id
    assert d.events[1]["data"]["level"] == "warn"

    # recovery ссылается на ПОСЛЕДНИЙ активный alert (второй), не первый
    fake.advance(60.0)
    d.check_alerts([])
    rec = d.events[2]["data"]
    assert rec["recovered"] is True
    assert rec["alert_id"] == second_alert_id


def test_suppressed_change_keeps_last_emitted_alert_id(monkeypatch):
    d, fake = _detector(monkeypatch)
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])       # baseline (тихо)
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])    # alert #1
    alert_id = d.events[0]["id"]
    # смена уровня внутри cooldown — состояние обновляется, но события нет
    fake.advance(10.0)
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])
    assert len(d.events) == 1
    # recovery ссылается на последний ЭМИТНУТЫЙ alert-событие
    fake.advance(60.0)
    d.check_alerts([])
    assert d.events[1]["data"]["alert_id"] == alert_id


def test_baseline_never_alerts_no_orphan_recovery(monkeypatch):
    d, fake = _detector(monkeypatch)
    # первое наблюдение danger — только baseline, события нет
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])
    assert len(d.events) == 0
    # метрика пропала: recovery НЕ эмится (иначе alert_id был бы осиротелым)
    fake.advance(60.0)
    d.check_alerts([])
    assert len(d.events) == 0


def test_recovered_alert_id_absent_only_with_active_alert(monkeypatch):
    """После recovery уровень возвращается к "normal": новый цикл
    normal→danger эмитит ОДИН alert с новым id (счётчик не переиспользуется),
    и следующий recovery ссылается уже на новый id."""
    d, fake = _detector(monkeypatch)
    d.check_alerts([_cpu_alert("warn", 85.0, 80.0)])       # baseline (тихо)
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])    # alert #1
    first_id = d.events[0]["id"]
    fake.advance(60.0)
    d.check_alerts([])                                     # recovery → #1
    assert d.events[1]["data"]["alert_id"] == first_id
    # новый цикл: после recovery уровень "normal" → переход normal→danger
    fake.advance(60.0)
    d.check_alerts([_cpu_alert("danger", 95.0, 90.0)])    # alert #2
    second_id = d.events[2]["id"]
    assert second_id > first_id
    fake.advance(60.0)
    d.check_alerts([])                                     # recovery → #2
    assert d.events[3]["data"]["alert_id"] == second_id