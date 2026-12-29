import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import { setLocale, t } from '../i18n'
import CpuPanel from '../components/CpuPanel.vue'
import DiskPanel from '../components/DiskPanel.vue'
import GpuPanel from '../components/GpuPanel.vue'
import MemPanel from '../components/MemPanel.vue'
import NetPanel from '../components/NetPanel.vue'
import LlamaProcessCard from '../components/LlamaProcessCard.vue'
import EngineTelemetryPanel from '../components/EngineTelemetryPanel.vue'
import RequestExplorer from '../components/RequestExplorer.vue'
import LastRequestBar from '../components/LastRequestBar.vue'
import BrandBar from '../components/BrandBar.vue'
import { lastRequestParts } from '../detailDesign'

// Task 9.2 sweep: user-visible numbers must follow the active locale
// (EN "42.2" vs RU "42,2") and units/labels must come from locale keys.

describe('i18n sweep: locale-aware numbers and units', () => {
  afterEach(() => setLocale('en'))

  it('CpuPanel formats usage, per-core tooltip and load with locale separators', () => {
    const cpu = {
      model: 'Test CPU', cores: 8, usage_pct: 42.16,
      per_core_pct: [42.16, null], load: [0.5, 1.25], mhz: 2400
    }
    setLocale('en')
    const en = mount(CpuPanel, { props: { cpu } })
    expect(en.text()).toContain('42.2%')
    expect(en.findAll('.core')[0].attributes('title')).toBe('Core 0: 42.2%')
    expect(en.text()).toContain('0.50 / 1.25')
    en.unmount()

    setLocale('ru')
    const ru = mount(CpuPanel, { props: { cpu } })
    expect(ru.text()).toContain('42,2%')
    expect(ru.findAll('.core')[0].attributes('title')).toBe('Ядро 0: 42,2%')
    expect(ru.text()).toContain('0,50 / 1,25')
    ru.unmount()
  })

  it('DiskPanel formats rates and usage percent with locale separators', () => {
    const disk = {
      mounts: [{ mount: '/', size_gb: 1000, used_gb: 750, avail_gb: 250, use_pct: 75.4 }],
      read_mb_s: 12.34, write_mb_s: 5.67
    }
    setLocale('en')
    const en = mount(DiskPanel, { props: { disk } })
    expect(en.text()).toContain('12.3 MB/s')
    expect(en.text()).toContain('75%')
    en.unmount()

    setLocale('ru')
    const ru = mount(DiskPanel, { props: { disk } })
    expect(ru.text()).toContain('12,3 MB/s')
    ru.unmount()
  })

  it('GpuPanel formats percentages and power with locale separators', () => {
    const gpu = {
      index: 0, name: 'GPU 0', util_pct: 42.16,
      mem_total_mb: 512, mem_used_mb: 256, mem_util_pct: 42.16,
      temp_c: 65.4, power_w: 90.5, power_limit_w: 120,
      fan_pct: 42.16, clock_mhz: 1500, mem_clock_mhz: 7000,
      apps: [], throttle: 0
    }
    setLocale('en')
    const en = mount(GpuPanel, { props: { gpu, alerts: [] } })
    expect(en.text()).toContain('42%')
    expect(en.text()).toContain('50.0%')
    expect(en.text()).toContain('90.5 / 120')
    en.unmount()

    setLocale('ru')
    const ru = mount(GpuPanel, { props: { gpu, alerts: [] } })
    expect(ru.text()).toContain('50,0%')
    expect(ru.text()).toContain('90,5 / 120')
    ru.unmount()
  })

  it('MemPanel localizes the buff/cache legend and usage percent', () => {
    const mem = { total_mb: 1000, used_mb: 400, buff_cache_mb: 200, available_mb: 400, swap_total_mb: 0 }
    setLocale('en')
    const en = mount(MemPanel, { props: { mem } })
    // EN reuses hostDetail.buff_cache ('Buff/Cache'), matching HostDetailView's
    // memory chart series name (consistency over the old lowercase literal).
    expect(en.text()).toContain('Buff/Cache 200 MB')
    expect(en.text()).toContain('40.0%')
    en.unmount()

    setLocale('ru')
    const ru = mount(MemPanel, { props: { mem } })
    expect(ru.text()).toContain('Буфер/Кэш 200 MB')
    expect(ru.text()).toContain('40,0%')
    ru.unmount()
  })

  it('NetPanel formats interface rates with locale separators', () => {
    const net = {
      ifaces: [{ name: 'eth0', rx_mb_s: 1.234, tx_mb_s: 12.5, rx_total_mb: 100, tx_total_mb: 200 }]
    }
    setLocale('en')
    const en = mount(NetPanel, { props: { net } })
    expect(en.text()).toContain('1.23 MB/s')
    en.unmount()

    setLocale('ru')
    const ru = mount(NetPanel, { props: { net } })
    expect(ru.text()).toContain('1,23 MB/s')
    ru.unmount()
  })

  it('LlamaProcessCard localizes labels and CPU percent', () => {
    const process = [
      { pid: 111, cpu_pct_realtime: 42.16, cpu_pct_lifetime: 99.95, rss_mb: 512, vsz_mb: 1024, threads: 4, elapsed: '2h', cmdline: 'llama-server', flags: { n_ctx: 4096, temp: 0.8 } },
      { pid: 222, cpu_pct_realtime: 1.5, cpu_pct_lifetime: 2.5, rss_mb: 128, vsz_mb: 256, threads: 2, elapsed: '1h', cmdline: 'llama-server -m b' }
    ]
    const service = { active: 'active (running)', unit: 'llama-server.service', since: 'x', cpu_total: '1h', memory: '1G', memory_peak: '2G', tasks: 5 }
    setLocale('en')
    const en = mount(LlamaProcessCard, { props: { process, service, hostId: 'i18n-test' } })
    expect(en.text()).toContain('Process 1')
    expect(en.text()).toContain('42.2%')
    expect(en.text()).toContain('Params table (2)')
    expect(en.text()).toContain('Tasks')
    en.unmount()

    setLocale('ru')
    const ru = mount(LlamaProcessCard, { props: { process, service, hostId: 'i18n-test' } })
    expect(ru.text()).toContain('Процесс 1')
    expect(ru.text()).toContain('42,2%')
    expect(ru.text()).toContain('Таблица параметров (2)')
    expect(ru.text()).toContain('Задачи')
    ru.unmount()

    setLocale('zh')
    const zh = mount(LlamaProcessCard, { props: { process, service, hostId: 'i18n-test' } })
    expect(zh.text()).toContain('进程 1')
    expect(zh.text()).toContain('参数表（2）')
    expect(zh.text()).toContain('任务')
    zh.unmount()
  })

  it('BrandBar renders the localized t/s unit next to speed stats', () => {
    const hosts = [{ id: 'h1', online: true, gen_speed_tps: 80.5, prompt_speed_tps: 20.25 }]
    setLocale('en')
    const en = mount(BrandBar, { props: { hosts, connected: true, transport: 'ws' } })
    expect(en.text()).toContain('80.5')
    expect(en.findAll('.unit').map((u) => u.text())).toContain('t/s')
    en.unmount()

    setLocale('ru')
    const ru = mount(BrandBar, { props: { hosts, connected: true, transport: 'ws' } })
    expect(ru.text()).toContain('80,5')
    expect(ru.findAll('.unit').map((u) => u.text())).toContain('т/с')
    expect(ru.text()).not.toContain('t/s')
    ru.unmount()
  })

  it('EngineTelemetryPanel localizes rate and duration units', () => {
    const status = { engine: '0.10.0', loaded: true }
    const telemetry = {
      best: { decode: { tok_s: 472.4, id: 'r_2' } },
      gaps: { gap_max_ms: 120, counts: { queue: 2 } }
    }
    setLocale('ru')
    const ru = mount(EngineTelemetryPanel, { props: { status, telemetry } })
    expect(ru.text()).toContain('472,4 т/с')
    expect(ru.text()).toContain('120 мс')
    ru.unmount()
  })

  it('RequestExplorer localizes row rates and detail values', () => {
    const requests = [{
      id: 'r_1', path: '/v1/chat/completions', slot: 0, time: 1000, finish: 'stop',
      prompt_tokens: 1000, reused: 400, output_tokens: 120, decode_tok_s: 80,
      drafts_offered: 10, drafts_accepted: 8
    }]
    setLocale('en')
    const en = mount(RequestExplorer, { props: { requests } })
    expect(en.find('.re-row').text()).toContain('80.0 t/s')
    expect(en.find('.re-detail').text()).toContain('8 / 10 (80%)')
    en.unmount()

    setLocale('ru')
    const ru = mount(RequestExplorer, { props: { requests } })
    expect(ru.find('.re-row').text()).toContain('80,0 т/с')
    expect(ru.find('.re-detail').text()).toContain('8 / 10 (80%)')
    ru.unmount()
  })

  it('detailDesign last-request parts and LastRequestBar follow the locale', () => {
    const req = { prompt_tokens: 1000, prompt_ms: 250, reused: 400, output_tokens: 120, decode_tok_s: 80, ttft_s: 0.25 }
    setLocale('en')
    expect(lastRequestParts(req, t).join(' · ')).toContain('80.0 t/s')
    setLocale('ru')
    expect(lastRequestParts(req, t).join(' · ')).toContain('80,0 т/с')

    const bar = mount(LastRequestBar, { props: { telemetry: { requests: [req] }, now: 0 } })
    expect(bar.text()).toContain('80,0 т/с')
    bar.unmount()
  })
})