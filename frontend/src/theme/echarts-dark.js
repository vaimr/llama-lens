import * as echarts from 'echarts'
import { chartTheme } from './index'
import { prefersReducedMotion } from '../motion'
import { formatNumber, formatTime } from '../format'

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"

export function baseOption() {
  const t = chartTheme()
  const mono = t.glow ? {} : { fontFamily: MONO }
  return {
    backgroundColor: 'transparent',
    animation: false,
    grid: { left: 52, right: 14, top: 26, bottom: 22 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: t.tooltipBg,
      borderColor: t.tooltipBorder,
      borderWidth: 1,
      ...(t.glow ? {} : { borderRadius: 0 }),
      textStyle: { color: t.tooltipText, fontSize: 11, ...mono },
      valueFormatter: (value) => (value === null || value === undefined ? '—' : formatNumber(value, { maximumFractionDigits: 2 })),
      axisPointer: {
        lineStyle: { color: t.axisPointer },
        label: { formatter: (p) => formatTime(p.value / 1000) }
      }
    },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: t.axisLine } },
      axisLabel: {
        color: t.dim,
        fontSize: 10,
        ...mono,
        formatter: (v) => formatTime(v / 1000)
      },
      splitLine: { show: false }
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: t.dim, fontSize: 10, ...mono },
      splitLine: { lineStyle: { color: t.splitLine } }
    }
  }
}

export function lineSeries(name, data, color, opts = {}) {
  const t = chartTheme()
  const s = {
    name,
    type: 'line',
    data,
    smooth: opts.step ? false : 0.2,
    step: opts.step ? 'start' : false,
    symbol: 'none',
    connectNulls: false,
    lineStyle: {
      width: 1.5,
      color,
      ...(t.glow ? { shadowBlur: 8, shadowColor: `${color}55` } : {})
    },
    itemStyle: { color },
    emphasis: { focus: 'series' }
  }
  if (opts.stack) s.stack = opts.stack
  if (opts.area) {
    s.areaStyle = t.glow
      ? {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: `${color}40` },
            { offset: 1, color: `${color}00` }
          ])
        }
      : { color: `${color}14` }
  }
  if (opts.yAxisIndex !== undefined) s.yAxisIndex = opts.yAxisIndex
  if (opts.markLine) s.markLine = opts.markLine
  return s
}

export function initChart(el) {
  return echarts.init(el, null, { renderer: 'canvas' })
}

// Value handed to the gauge series data (clamped 0..100, rounded to 0.1).
// Shared by full gaugeOption builds and incremental per-tick setOption
// updates (design D10) so both paths stay byte-identical.
export function gaugeDataValue(value) {
  const has = value !== null && value !== undefined && Number.isFinite(value)
  const v = has ? Math.max(0, Math.min(100, value)) : 0
  return Math.round(v * 10) / 10
}

export function gaugeOption(value, color, zones) {
  const t = chartTheme()
  const zoneColors = zones || t.gaugeZones
  const reduced = prefersReducedMotion()
  return {
    backgroundColor: 'transparent',
    animation: !reduced,
    animationDuration: reduced ? 0 : 300,
    animationDurationUpdate: reduced ? 0 : 300,
    animationEasingUpdate: 'cubicOut',
    series: [
      {
        type: 'gauge',
        min: 0,
        max: 100,
        startAngle: 210,
        endAngle: -30,
        radius: '80%',
        center: ['50%', '58%'],
        splitNumber: 4,
        axisLine: {
          lineStyle: {
            width: 12,
            color: zoneColors
          }
        },
        pointer: {
          length: '58%',
          width: 3,
          itemStyle: {
            color,
            ...(t.glow ? { shadowBlur: 6, shadowColor: `${color}88` } : {})
          }
        },
        anchor: {
          show: true,
          size: 8,
          itemStyle: { color: t.gaugeAnchorBg, borderColor: color, borderWidth: 2 }
        },
        progress: {
          show: true,
          width: 12,
          roundCap: t.glow,
          itemStyle: {
            color,
            ...(t.glow ? { shadowBlur: 10, shadowColor: `${color}55` } : {})
          }
        },
        axisTick: {
          show: true,
          splitNumber: 5,
          distance: -14,
          length: 3,
          lineStyle: { color: t.gaugeTick, width: 1 }
        },
        splitLine: {
          show: true,
          distance: -15,
          length: 7,
          lineStyle: { color: t.gaugeSplit, width: 1 }
        },
        axisLabel: {
          show: true,
          distance: 10,
          color: t.faint,
          fontSize: 9,
          fontFamily: 'JetBrains Mono, Roboto Mono, monospace'
        },
        title: { show: false },
        detail: { show: false },
        data: [{ value: gaugeDataValue(value) }]
      }
    ]
  }
}
