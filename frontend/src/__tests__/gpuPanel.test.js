import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import GpuPanel from '../components/GpuPanel.vue'

// AMD (amd-smi) payloads can carry vendor-shaped fields: power as
// {"value": 115, "unit": "W"} instead of a bare number. The card must render
// them and never crash (previously .toFixed on a dict killed the whole GPU
// section).
const AMD_GPU = {
  index: 0,
  name: 'AMD GPU 0',
  driver: 'amdgpu N/A',
  mem_total_mb: 512,
  mem_used_mb: 233,
  mem_free_mb: 279,
  util_pct: 0.0,
  mem_util_pct: null,
  temp_c: 85.0,
  power_w: { value: 115, unit: 'W' },
  power_limit_w: null,
  fan_pct: null,
  clock_mhz: null,
  mem_clock_mhz: null,
  pcie_gen: 0,
  pcie_width: 0,
  pstate: 'AMDSMI_DEV_PERF_LEVEL_AUTO',
  temp_mem_c: null,
  ecc_corrected: 0,
  ecc_uncorrected: 0,
  throttle: 0,
  apps: [],
  cuda: null
}

describe('GpuPanel vendor payload tolerance', () => {
  it('renders an amd-smi power dict without crashing', () => {
    const wrapper = mount(GpuPanel, { props: { gpu: AMD_GPU, alerts: [] } })
    expect(wrapper.find('.gpu').exists()).toBe(true)
    expect(wrapper.text()).toContain('115.0')
    expect(wrapper.text()).not.toContain('NaN')
  })

  it('keeps numeric power working and shows dash for null/NaN', () => {
    const num = mount(GpuPanel, { props: { gpu: { ...AMD_GPU, power_w: 90.5, power_limit_w: 120 }, alerts: [] } })
    expect(num.text()).toContain('90.5 / 120')
    const bad = mount(GpuPanel, { props: { gpu: { ...AMD_GPU, power_w: Number.NaN }, alerts: [] } })
    expect(bad.text()).not.toContain('NaN')
  })
})
