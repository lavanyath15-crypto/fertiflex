import { beforeEach, describe, expect, test, vi } from 'vitest'
import { clearWeatherCache, getWeather } from './weather.js'

const at = (time) => new Date(`2026-11-12T${time}:00+05:30`)
const reply = (daily) => ({ ok: true, json: async () => ({ daily }) })
const good = {
  time: ['2026-11-11', '2026-11-12'],
  et0_fao_evapotranspiration: [9, 5.2],
  precipitation_sum: [9, 0.4],
  temperature_2m_max: [9, 31.5],
}
const ask = (fetchImpl, now = at('06:00'), location = { lat: 18.5, lon: 73.9 }) =>
  getWeather({ location, timezone: 'Asia/Kolkata', now, fetchImpl })

beforeEach(() => clearWeatherCache())

describe('getWeather', () => {
  test("uses today's row in farm time", async () => {
    expect(await ask(async () => reply(good))).toEqual({ day: '2026-11-12', et0: 5.2, rain: 0.4, tempMax: 31.5 })
  })
  test('asks for the farm location', async () => {
    const fetchImpl = vi.fn(async () => reply(good))
    await ask(fetchImpl)
    const url = new URL(fetchImpl.mock.calls[0][0])
    expect(url.searchParams.get('latitude')).toBe('18.5')
    expect(url.searchParams.get('longitude')).toBe('73.9')
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata')
  })
  test('does not ask again within 60 minutes, but does after', async () => {
    const fetchImpl = vi.fn(async () => reply(good))
    await ask(fetchImpl, at('06:00'))
    await ask(fetchImpl, at('06:59'))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await ask(fetchImpl, at('07:01'))
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
  test('a new location is asked for straight away', async () => {
    const fetchImpl = vi.fn(async () => reply(good))
    await ask(fetchImpl)
    await ask(fetchImpl, at('06:01'), { lat: 10, lon: 76 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
  test("falls back to the same day's saved result when a request fails", async () => {
    await ask(async () => reply(good), at('06:00'))
    expect(await ask(async () => { throw new Error('offline') }, at('09:00'))).toMatchObject({ et0: 5.2 })
  })
  test("never uses yesterday's result", async () => {
    await ask(async () => reply(good), at('06:00'))
    const tomorrow = new Date('2026-11-13T06:00:00+05:30')
    expect(await ask(async () => { throw new Error('offline') }, tomorrow)).toBeNull()
  })
  test('failure with nothing saved gives null', async () => {
    expect(await ask(async () => { throw new Error('offline') })).toBeNull()
    expect(await ask(async () => ({ ok: false, status: 500 }))).toBeNull()
  })
  test('a missing value gives null, not 0', async () => {
    expect(await ask(async () => reply({ ...good, et0_fao_evapotranspiration: [9, null] }))).toBeNull()
    expect(await ask(async () => reply({ ...good, precipitation_sum: [9, null] }))).toBeNull()
  })
  test('no location gives null without a request', async () => {
    const fetchImpl = vi.fn()
    expect(await ask(fetchImpl, at('06:00'), null)).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
