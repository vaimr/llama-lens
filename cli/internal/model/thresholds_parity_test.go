package model

import (
	"encoding/json"
	"os"
	"testing"
)

// 共享 fixture（backend/tests/fixtures/thresholds_parity.json）：
// backend pytest 与 Go CLI 测试共用，保证两端阈值分类一致。
const parityFixturePath = "../../../backend/tests/fixtures/thresholds_parity.json"

type parityFixture struct {
	Thresholds map[string]parityThreshold `json:"thresholds"`
	Inverted   []string                   `json:"inverted_metrics"`
	Cases      []parityCase               `json:"cases"`
}

type parityThreshold struct {
	Warn   float64 `json:"warn"`
	Danger float64 `json:"danger"`
}

type parityCase struct {
	Name     string  `json:"name"`
	Kind     string  `json:"kind"`
	Value    float64 `json:"value"`
	Expected *string `json:"expected"` // null → 该指标无告警
}

// TestThresholdsParityFixture 用 fixture 的阈值（非内置默认）构造 ThresholdConfig，
// 按 kind 构造输入走可配置评估路径，断言对应指标的告警级别与 expected 一致。
func TestThresholdsParityFixture(t *testing.T) {
	raw, err := os.ReadFile(parityFixturePath)
	if err != nil {
		t.Fatalf("读取共享 fixture 失败: %v", err)
	}
	var fx parityFixture
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatalf("解析 fixture 失败: %v", err)
	}
	if len(fx.Thresholds) == 0 || len(fx.Cases) == 0 {
		t.Fatal("fixture 为空")
	}

	// 精确使用 fixture 阈值（验证可配置路径，而非 DefaultThresholds）。
	thr := ThresholdConfig{
		Thresholds: make(map[string][2]float64, len(fx.Thresholds)),
		Inverted:   make(map[string]bool),
	}
	for metric, v := range fx.Thresholds {
		thr.Thresholds[metric] = [2]float64{v.Warn, v.Danger}
	}
	for _, m := range fx.Inverted {
		thr.Inverted[m] = true
	}

	for _, c := range fx.Cases {
		c := c
		t.Run(c.Name, func(t *testing.T) {
			var llama LlamaAPI
			var host HostMetrics
			var logst LogState
			metric := ""
			switch c.Kind {
			case "cpu":
				host = HostMetrics{Reachable: true, CPU: CPUInfo{UsagePct: &c.Value}}
				metric = "cpu"
			case "gpu_util":
				host = HostMetrics{Reachable: true, GPUs: []GPU{{Index: 0, UtilPct: c.Value}}}
				metric = "gpu0.util"
			case "mtp_pct":
				llama = LlamaAPI{Online: true}
				frac := c.Value / 100.0
				logst = LogState{MTP: MTP{Acceptance: &frac}}
				metric = "mtp"
			default:
				t.Fatalf("未知 kind %q", c.Kind)
			}

			alerts := EvaluateAlertsWith(thr, llama, host, logst)
			var got *string
			for _, a := range alerts {
				if a.Metric == metric {
					lvl := a.Level
					got = &lvl
				}
			}
			if c.Expected == nil {
				if got != nil {
					t.Fatalf("期望无告警，实际 %s（value=%v）", *got, c.Value)
				}
				return
			}
			if got == nil {
				t.Fatalf("期望 %s，实际无告警（value=%v）", *c.Expected, c.Value)
			}
			if *got != *c.Expected {
				t.Fatalf("期望 %s，实际 %s（value=%v）", *c.Expected, *got, c.Value)
			}
		})
	}
}
