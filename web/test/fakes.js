import { vi } from 'vitest'

// Answers requests from a table such as { 'GET /api/overview': body }.
// A value can be a function, and { status, body } sets the status.
export function fakeServer(routes) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (path, { method = 'GET', body } = {}) => {
    const key = `${method} ${path}`
    calls.push({ key, body: body && JSON.parse(body) })
    if (!(key in routes)) throw new Error(`No fake answer for ${key}`)
    let answer = routes[key]
    if (typeof answer === 'function') answer = await answer()
    const { status = 200, body: reply } = answer?.status ? answer : { body: answer }
    return { ok: status < 400, status, json: async () => reply }
  }))
  return { calls, routes }
}

export const plot = (over) => ({
  id: 'A', crop: 'Tomato', demo: true, day: 42, stage: 'flowering', moisture: 28, threshold: 60, soilTempC: 24,
  readingAgeMin: 2, lastDecision: null, ...over,
})

export const job = (over) => ({
  id: 'j1', plotId: 'A', day: '2026-11-12', status: 'suggested', litres: 13.3, mlA: 43.2, mlB: 9.6, doseKey: 'flowering-2',
  reasons: {
    day: 42, stage: 'flowering', et0: 5.2, kc: 1.15, etc: 5.98, rain: 0, gross: 6.64, moisture: 28, threshold: 60,
    litresNeeded: 13.3, fertilizerNote: '', shortfall: { p: 0, k: 0.343 },
  },
  suggestedAt: '2026-11-12T00:30:00.000Z', expiresAt: '2026-11-12T12:30:00.000Z',
  litresDelivered: 0, mlADelivered: 0, mlBDelivered: 0, ...over,
})

export const overview = (over) => ({
  weather: { day: '2026-11-12', et0: 5.2, rain: 0, tempMax: 31 },
  device: { online: true, state: 'IDLE', fault: null, lastSeenAt: '2026-11-12T00:30:00.000Z' },
  plots: [plot(), plot({ id: 'B', crop: 'Chilli', moisture: 52 })],
  openJobs: [], ...over,
})
