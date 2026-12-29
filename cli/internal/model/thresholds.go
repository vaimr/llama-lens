package model

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// thresholdFetchTimeout 面板阈值拉取的 HTTP 超时（与 llama.timeout 默认 3s 一致）。
const thresholdFetchTimeout = 3 * time.Second

// ThresholdConfig 是完整解析后的告警阈值配置：
// 全量 warn/danger 表 + inverted（“低于阈值告警”）指标集合。
// 放在 model 包（而非 cfg）以便直接复用 DefaultThresholds/InvertedMetrics 兜底，
// 且避免 model→cfg 的反向依赖（cfg 已被 model 引用）。
type ThresholdConfig struct {
	Thresholds map[string][2]float64 // metric -> [warn, danger]
	Inverted   map[string]bool       // metric -> true 表示低于阈值告警
}

// DefaultThresholdConfig 返回内置默认阈值配置的副本（可安全修改）。
func DefaultThresholdConfig() ThresholdConfig {
	return ThresholdConfig{
		Thresholds: copyThresholds(DefaultThresholds),
		Inverted:   copyInverted(InvertedMetrics),
	}
}

// normalized 返回可用配置：nil 字段回退内置默认，map 均为副本（与调用方隔离）。
func (t ThresholdConfig) normalized() ThresholdConfig {
	if t.Thresholds == nil {
		t.Thresholds = DefaultThresholds
	}
	if t.Inverted == nil {
		t.Inverted = InvertedMetrics
	}
	return t
}

// ---------- 面板 /api/thresholds 响应解析 ----------

// thresholdsResponse 对应 GET <panel-url>/api/thresholds 的 JSON：
// {"hosts": {hostId: {"thresholds": {metric: {"warn": n, "danger": n}}, "inverted_metrics": ["mtp"]}}}
type thresholdsResponse struct {
	Hosts map[string]thresholdsHost `json:"hosts"`
}

type thresholdsHost struct {
	Thresholds      map[string]thresholdsEntry `json:"thresholds"`
	InvertedMetrics []string                   `json:"inverted_metrics"`
}

type thresholdsEntry struct {
	Warn   *float64 `json:"warn"`
	Danger *float64 `json:"danger"`
}

// FetchThresholds 从面板拉取 hostID 的解析阈值并与内置默认合并：
// 响应中缺失的指标（或 warn/danger 不全的条目）回退 DefaultThresholds，
// inverted_metrics 缺失时回退 InvertedMetrics。
//
// 以下情况返回内置默认配置 + 错误（调用方应记日志后继续用默认值，下次刷新重试）：
//   - panelURL 或 hostID 为空（--panel-url 必须配合 --host-id 使用）
//   - 网络不可达 / 超时 / 非 200 / JSON 格式错误 / 响应中无该 hostID
func FetchThresholds(panelURL, hostID string) (ThresholdConfig, error) {
	def := DefaultThresholdConfig()
	panelURL = strings.TrimSpace(panelURL)
	hostID = strings.TrimSpace(hostID)
	if panelURL == "" {
		return def, fmt.Errorf("panel-url 为空（独立模式应使用内置默认阈值）")
	}
	if hostID == "" {
		return def, fmt.Errorf("host-id 为空（--panel-url 时必须同时指定 --host-id）")
	}

	endpoint := strings.TrimRight(panelURL, "/") + "/api/thresholds"
	client := &http.Client{Timeout: thresholdFetchTimeout}
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return def, fmt.Errorf("构造请求失败: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return def, fmt.Errorf("拉取 %s 失败: %w", endpoint, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return def, fmt.Errorf("拉取 %s 失败: HTTP %d", endpoint, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return def, fmt.Errorf("读取 %s 响应失败: %w", endpoint, err)
	}

	var payload thresholdsResponse
	if err := json.Unmarshal(body, &payload); err != nil {
		return def, fmt.Errorf("响应不是合法 JSON: %w", err)
	}
	h, ok := payload.Hosts[hostID]
	if !ok {
		return def, fmt.Errorf("响应中无主机 %q 的阈值", hostID)
	}

	// 合并：以默认为底，响应中的完整条目（warn+danger 都在）覆盖。
	cfg := def
	for metric, e := range h.Thresholds {
		if e.Warn != nil && e.Danger != nil {
			cfg.Thresholds[strings.TrimSpace(metric)] = [2]float64{*e.Warn, *e.Danger}
		}
	}
	if len(h.InvertedMetrics) > 0 {
		inv := make(map[string]bool, len(h.InvertedMetrics))
		for _, m := range h.InvertedMetrics {
			m = strings.TrimSpace(m)
			if m != "" {
				inv[m] = true
			}
		}
		cfg.Inverted = inv
	}
	return cfg, nil
}

func copyThresholds(src map[string][2]float64) map[string][2]float64 {
	dst := make(map[string][2]float64, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}

func copyInverted(src map[string]bool) map[string]bool {
	dst := make(map[string]bool, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}
