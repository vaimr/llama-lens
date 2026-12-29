package model

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"llamalens-cli/internal/cfg"
)

// thresholdsServer 返回一个按 path 响应固定 JSON 的测试服务器。
func thresholdsServer(t *testing.T, status int, body string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/thresholds" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func alertFor(alerts []Alert, metric string) *Alert {
	for i := range alerts {
		if alerts[i].Metric == metric {
			return &alerts[i]
		}
	}
	return nil
}

// TestFetchThresholdsOverrides 验证：非默认覆盖被应用、缺失指标回退默认、
// 评估结果随覆盖阈值变化（EvaluateAlertsWith 与 World.Tick 两条路径）。
func TestFetchThresholdsOverrides(t *testing.T) {
	srv := thresholdsServer(t, http.StatusOK, `{"hosts":{"h1":{
		"thresholds":{"cpu":{"warn":10,"danger":20},"mtp":{"warn":70,"danger":50}},
		"inverted_metrics":["mtp"]}}}`)

	thr, err := FetchThresholds(srv.URL, "h1")
	if err != nil {
		t.Fatalf("FetchThresholds 失败: %v", err)
	}
	if got := thr.Thresholds["cpu"]; got != [2]float64{10, 20} {
		t.Fatalf("cpu 覆盖未生效: %v", got)
	}
	if got := thr.Thresholds["mtp"]; got != [2]float64{70, 50} {
		t.Fatalf("mtp 覆盖未生效: %v", got)
	}
	// 缺失指标回退内置默认
	if got, want := thr.Thresholds["gpu_util"], DefaultThresholds["gpu_util"]; got != want {
		t.Fatalf("缺失指标应回退默认: got %v want %v", got, want)
	}
	if !thr.Inverted["mtp"] {
		t.Fatal("inverted mtp 应生效")
	}

	// EvaluateAlertsWith：cpu 15 → warn（≥10 且 <20，默认阈值下 15 不会告警）
	cpu := 15.0
	alerts := EvaluateAlertsWith(thr, LlamaAPI{Online: true},
		HostMetrics{Reachable: true, CPU: CPUInfo{UsagePct: &cpu}}, LogState{})
	a := alertFor(alerts, "cpu")
	if a == nil || a.Level != "warn" || a.Threshold != 10 {
		t.Fatalf("cpu 15 期望 warn@10，实际 %+v", a)
	}
	// mtp inverted：acceptance 0.60 → 60 ≤ 70 → warn（默认阈值 80/65 下 60 也告警，
	// 但 threshold 字段应反映覆盖值 70）
	frac := 0.60
	alerts = EvaluateAlertsWith(thr, LlamaAPI{Online: true}, HostMetrics{Reachable: true},
		LogState{MTP: MTP{Acceptance: &frac}})
	a = alertFor(alerts, "mtp")
	if a == nil || a.Level != "warn" || a.Threshold != 70 {
		t.Fatalf("mtp 60%% 期望 warn@70，实际 %+v", a)
	}

	// World.Tick 路径：SetThresholds 后快照告警同样使用覆盖阈值。
	w := NewWorld(cfg.Default(), NewEventDetector(50), NewDiffEngine(),
		NewRingBuffer(100), NewRingBuffer(100))
	w.SetThresholds(thr)
	w.SetLlama(LlamaAPI{Online: true})
	w.SetHost(HostMetrics{Reachable: true, CPU: CPUInfo{UsagePct: &cpu}})
	w.Tick()
	snap := w.Snapshot()
	if snap == nil {
		t.Fatal("snapshot is nil")
	}
	a = alertFor(snap.Alerts, "cpu")
	if a == nil || a.Level != "warn" {
		t.Fatalf("World.Tick cpu 期望 warn，实际 %+v", a)
	}
}

// TestFetchThresholdsFallbacks 验证各类失败/异常都回退内置默认并返回错误。
func TestFetchThresholdsFallbacks(t *testing.T) {
	def := DefaultThresholdConfig()

	malformed := thresholdsServer(t, http.StatusOK, `not json`)
	httpErr := thresholdsServer(t, http.StatusInternalServerError, `{}`)
	hostMissing := thresholdsServer(t, http.StatusOK, `{"hosts":{"other":{}}}`)

	cases := []struct {
		name   string
		url    string
		hostID string
		srv    *httptest.Server
		useSrv bool
	}{
		{name: "empty panel-url", url: "", hostID: "h1"},
		{name: "empty host-id", url: "", hostID: ""},
		{name: "unreachable", url: "http://127.0.0.1:1", hostID: "h1"},
		{name: "malformed json", srv: malformed, useSrv: true, hostID: "h1"},
		{name: "http 500", srv: httpErr, useSrv: true, hostID: "h1"},
		{name: "host missing", srv: hostMissing, useSrv: true, hostID: "h1"},
	}
	for _, c := range cases {
		c := c
		t.Run(c.name, func(t *testing.T) {
			url := c.url
			if c.useSrv {
				url = c.srv.URL
			}
			thr, err := FetchThresholds(url, c.hostID)
			if err == nil {
				t.Fatal("期望错误，实际 nil")
			}
			if len(thr.Thresholds) != len(def.Thresholds) {
				t.Fatalf("应回退默认阈值表: %v", thr.Thresholds)
			}
			for k, v := range def.Thresholds {
				if thr.Thresholds[k] != v {
					t.Fatalf("指标 %s 应回退默认 %v，实际 %v", k, v, thr.Thresholds[k])
				}
			}
			if len(thr.Inverted) != len(def.Inverted) {
				t.Fatalf("应回退默认 inverted 集合: %v", thr.Inverted)
			}
			for k := range def.Inverted {
				if !thr.Inverted[k] {
					t.Fatalf("inverted %s 应回退默认", k)
				}
			}
		})
	}
}

// TestFetchThresholdsPartialEntry 验证 warn/danger 不全的条目回退该指标默认值。
func TestFetchThresholdsPartialEntry(t *testing.T) {
	srv := thresholdsServer(t, http.StatusOK,
		`{"hosts":{"h1":{"thresholds":{"cpu":{"warn":10},"mtp":{"warn":70,"danger":50}}}}}`)
	thr, err := FetchThresholds(srv.URL, "h1")
	if err != nil {
		t.Fatalf("FetchThresholds 失败: %v", err)
	}
	if got := thr.Thresholds["cpu"]; got != DefaultThresholds["cpu"] {
		t.Fatalf("warn 缺失的 cpu 条目应回退默认: %v", got)
	}
	if got := thr.Thresholds["mtp"]; got != [2]float64{70, 50} {
		t.Fatalf("mtp 覆盖未生效: %v", got)
	}
	// inverted_metrics 缺失 → 回退默认（mtp 仍 inverted）
	if !thr.Inverted["mtp"] {
		t.Fatal("inverted_metrics 缺失时应回退默认（mtp inverted）")
	}
}

// TestWorldDefaultThresholds 验证未设置时 World 使用内置默认阈值。
func TestWorldDefaultThresholds(t *testing.T) {
	w := NewWorld(cfg.Default(), NewEventDetector(50), NewDiffEngine(),
		NewRingBuffer(100), NewRingBuffer(100))
	// cpu 85：默认阈值 80/90 → warn
	cpu := 85.0
	w.SetLlama(LlamaAPI{Online: true})
	w.SetHost(HostMetrics{Reachable: true, CPU: CPUInfo{UsagePct: &cpu}})
	w.Tick()
	snap := w.Snapshot()
	a := alertFor(snap.Alerts, "cpu")
	if a == nil || a.Level != "warn" || a.Threshold != 80 {
		t.Fatalf("默认阈值下 cpu 85 期望 warn@80，实际 %+v", a)
	}
}
