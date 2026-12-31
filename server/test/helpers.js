import { basename } from 'node:path'
import mongoose from 'mongoose'
import { vi } from 'vitest'
import { connect, seed } from '../src/db.js'
import { Job, Plot, Reading, Settings } from '../src/models.js'
import { clearWeatherCache } from '../src/weather.js'

// Each test worker has its own database, so test files can run side by side.
export const TEST_DB = `mongodb://127.0.0.1:27017/fertiflex_test_${basename(process.cwd())}_${process.env.VITEST_POOL_ID ?? 1}`

// A moment on the farm's 12 November 2026, which is day 42 for the plots below.
export const at = (time, day = '2026-11-12') => new Date(`${day}T${time}:00+05:30`)
export const rawFor = (percent) => 3000 - percent * 18

export async function startDb() {
  await connect(TEST_DB)
}

export async function stopDb() {
  await mongoose.disconnect()
}

// An empty database, then two plots and a machine that are fully set up.
export async function freshFarm() {
  if (!mongoose.connection.name.startsWith('fertiflex_test')) throw new Error('Refusing to clear a non-test database')
  await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})))
  await seed()
  await Plot.updateMany({}, { areaM2: 2, plantingDay: '2026-10-01', soilTest: { n: 400, p: 15, k: 200 } })
  await Settings.updateOne({}, {
    location: { lat: 18.5, lon: 73.9 }, tankLitres: 20, pumpMlPerSec: { a: 2, b: 2 }, minDoseMl: 5,
    stockA: { n: 31 }, stockB: { p: 52, k: 34 },
  })
  setWeather({})
}

const realFetch = globalThis.fetch

export function setWeather({ et0 = 5.2, rain = 0, tempMax = 31 }) {
  clearWeatherCache()
  vi.stubGlobal('fetch', async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return realFetch(url, options)
    const start = Date.parse('2026-11-01')
    const time = Array.from({ length: 60 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10))
    if (!String(url).includes('open-meteo')) throw new Error(`Unexpected request in a test: ${url}`)
    return {
      ok: true,
      json: async () => ({ daily: {
        time,
        et0_fao_evapotranspiration: time.map(() => et0),
        precipitation_sum: time.map(() => rain),
        temperature_2m_max: time.map(() => tempMax),
      } }),
    }
  })
}

export const addReading = (plotId, when, { moisture = 28, soilTempC = 24, moistureRaw = rawFor(moisture) } = {}) =>
  Reading.create({ plotId, at: when, moistureRaw, soilTempC })

export const jobsOf = (plotId) => Job.find({ plotId }).sort({ suggestedAt: 1, _id: 1 }).lean()
