"""REST 路由（架构文档 §6.1）。"""
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request

from .config import INVERTED_METRICS
from .monitor import MonitorRegistry

router = APIRouter(prefix="/api")

VALID_WINDOWS = (300, 900, 3600)


def _registry(request: Request) -> MonitorRegistry:
    return request.app.state.registry


def _monitor(request: Request, host_id: str):
    m = _registry(request).get(host_id)
    if m is None:
        raise HTTPException(status_code=404, detail="unknown host: %s" % host_id)
    return m


@router.get("/health")
async def panel_health(request: Request):
    reg = _registry(request)
    hosts = {}
    for mid, m in reg.monitors.items():
        snap = m.snapshot()
        hosts[mid] = {
            "llama_online": snap["llama"]["online"],
            "backend_type": snap["llama"].get("backend_type"),
            "ssh_ok": snap["host_metrics"].get("reachable", False),
        }
    return {"status": "ok", "hosts": hosts}


@router.get("/hosts")
async def list_hosts(request: Request):
    return _registry(request).list()


@router.get("/hosts/{host_id}/overview")
async def host_overview(request: Request, host_id: str):
    return _monitor(request, host_id).snapshot()


@router.get("/hosts/{host_id}/history")
async def host_history(request: Request, host_id: str,
                       window: int = Query(default=300)):
    if window not in VALID_WINDOWS:
        window = 300
    return _monitor(request, host_id).history(window)


@router.get("/hosts/{host_id}/events")
async def host_events(request: Request, host_id: str,
                      limit: int = Query(default=50, ge=1, le=200)):
    return _monitor(request, host_id).events_list(limit)


@router.get("/thresholds")
async def thresholds(request: Request):
    """Additive (task 10.2): резолвнутые пороги каждого хоста + инвертные метрики.

    Читает monitor.cfg.thresholds (глобальный дефолт → глобальный оверрайд →
    per-host оверрайд) и config.INVERTED_METRICS.
    """
    reg = _registry(request)
    hosts = {}
    for hid, m in reg.monitors.items():
        hosts[hid] = {
            "thresholds": m.resolved_thresholds(),
            "inverted_metrics": sorted(INVERTED_METRICS),
        }
    return {"hosts": hosts}


# ---------------------------------------------------------------------------
# Совокупная статистика (аналог llama-swap)
# ---------------------------------------------------------------------------

@router.get("/stats")
async def stats(request: Request):
    """Срез по каждому бэкенду + суммарная статистика."""
    return _registry(request).stats_snapshot()


@router.post("/hosts/{host_id}/stats/reset")
async def reset_host_stats(request: Request, host_id: str):
    snap = _registry(request).reset_host(host_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="unknown host: %s" % host_id)
    return {"ok": True, "host_id": host_id, "stats": snap}


@router.post("/stats/reset")
async def reset_all_stats(request: Request):
    return {"ok": True, "stats": _registry(request).reset_all()}
