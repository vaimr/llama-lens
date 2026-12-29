async function getJson(url, opts) {
  const fetchOpts = { headers: { Accept: 'application/json' }, ...(opts || {}) }
  if (opts && opts.headers) fetchOpts.headers = { Accept: 'application/json', ...opts.headers }
  const resp = await fetch(url, fetchOpts)
  if (!resp.ok) throw new Error(`${url} → ${resp.status}`)
  return resp.json()
}

async function postJson(url, body, opts) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
    ...(opts || {})
  })
  if (!resp.ok) throw new Error(`${url} → ${resp.status}`)
  return resp.json()
}

export const api = {
  hosts: (opts) => getJson('/api/hosts', opts),
  overview: (id, opts) => getJson(`/api/hosts/${encodeURIComponent(id)}/overview`, opts),
  history: (id, window, opts) => getJson(`/api/hosts/${encodeURIComponent(id)}/history?window=${window}`, opts),
  events: (id, limit = 50, opts) => getJson(`/api/hosts/${encodeURIComponent(id)}/events?limit=${limit}`, opts),
  stats: (opts) => getJson('/api/stats', opts),
  thresholds: (opts) => getJson('/api/thresholds', opts),
  resetAllStats: () => postJson('/api/stats/reset'),
  resetHostStats: (id) => postJson(`/api/hosts/${encodeURIComponent(id)}/stats/reset`)
}
