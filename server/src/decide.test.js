import { describe, expect, test } from 'vitest'
import { decidePlot } from './decide.js'
import { DEFAULT_CROPS, DEFAULT_SETTINGS } from './formulas/defaults.js'

const now = new Date('2026-11-12T06:00:00+05:30')
const minutesAgo = (m) => new Date(now - m * 60_000)
const rawFor = (percent) => 3000 - percent * 18

const decide = ({ plot, settings, weather, reading, ...rest } = {}) =>
  decidePlot({
    plot: {
      areaM2: 2, plantingDay: '2026-10-01', soilTest: { n: 400, p: 15, k: 200 },
      threshold: 60, soilDry: 3000, soilWet: 1200, ...plot,
    },
    crop: DEFAULT_CROPS.tomato,
    settings: {
      ...DEFAULT_SETTINGS, location: { lat: 18.5, lon: 73.9 }, tankLitres: 20,
      pumpMlPerSec: { a: 2, b: 2 }, minDoseMl: 5, stockA: { n: 31 }, stockB: { p: 52, k: 34 }, ...settings,
    },
    weather: weather === null ? null : { day: '2026-11-12', et0: 5.2, rain: 0, tempMax: 31, ...weather },
    reading: reading === null ? null : { at: minutesAgo(2), moistureRaw: rawFor(28), soilTempC: 24, ...reading },
    deviceState: 'IDLE', today: '2026-11-12', now, litresToday: 0, usedDoseKeys: [], daysSinceDose: null, hasOpenJob: false,
    ...rest,
  })

describe('when a job is needed', () => {
  test('the base case matches the design example', () => {
    expect(decide()).toMatchObject({
      kind: 'job', litres: 13.3, remainingLitres: 0, mlA: 43.2, mlB: 9.6, doseKey: 'flowering-2',
      reasons: { day: 42, stage: 'flowering', et0: 5.2, kc: 1.15, rain: 0, moisture: 28, threshold: 60, litresNeeded: 13.3, fertilizerNote: '' },
    })
  })
  test('a job never exceeds the tank', () => {
    expect(decide({ settings: { tankLitres: 10 } })).toMatchObject({ kind: 'job', litres: 10, remainingLitres: 3.3 })
  })
  test('a reading exactly 30 minutes old is still used', () => {
    expect(decide({ reading: { at: minutesAgo(30) } }).kind).toBe('job')
  })
})

describe('fertilizer inside a job', () => {
  const waterOnly = (note) => ({ kind: 'job', mlA: 0, mlB: 0, doseKey: null, reasons: { fertilizerNote: expect.stringMatching(note) } })

  test('a dose already given is not repeated', () => {
    expect(decide({ usedDoseKeys: ['flowering-2'] })).toMatchObject(waterOnly(/already given/i))
  })
  test('doses are at least half a slot apart: 2 days in flowering, 4 in fruiting', () => {
    expect(decide({ daysSinceDose: 1 })).toMatchObject(waterOnly(/1 day ago/))
    expect(decide({ daysSinceDose: 2 }).doseKey).toBe('flowering-2')
    const fruiting = { plot: { plantingDay: '2026-09-01' } }
    expect(decide({ ...fruiting, daysSinceDose: 3 })).toMatchObject(waterOnly(/3 days ago/))
    expect(decide({ ...fruiting, daysSinceDose: 4 }).doseKey).toBe('fruiting-1')
  })
  test('heavy rain holds the dose', () => {
    expect(decide({ weather: { et0: 20, rain: 11 } })).toMatchObject(waterOnly(/rain/i))
  })
  test('cold soil holds the dose', () => {
    expect(decide({ reading: { soilTempC: 14 } })).toMatchObject(waterOnly(/cold/i))
  })
  test('an unknown soil temperature allows the dose but says so', () => {
    const d = decide({ reading: { soilTempC: null } })
    expect(d).toMatchObject({ mlA: 43.2, doseKey: 'flowering-2' })
    expect(d.reasons.fertilizerNote).toMatch(/temperature was not checked/i)
  })
  test('after the last dose of the season there is water only', () => {
    expect(decide({ plot: { plantingDay: '2026-07-01' } })).toMatchObject(waterOnly(/season/i))
  })
  test('missing fertilizer setup gives water only, with the reason', () => {
    expect(decide({ settings: { stockA: { n: null } } })).toMatchObject(waterOnly(/stock A/))
  })
})

describe('when no water is needed', () => {
  test.each([
    ['soil at the threshold', { reading: { moistureRaw: rawFor(60) } }, 'wet'],
    ['rain covers the need', { weather: { rain: 8 } }, 'noNeed'],
    ['under 1 L left today', { litresToday: 12.8 }, 'noNeed'],
  ])('%s', (_name, change, code) => {
    expect(decide(change)).toMatchObject({ kind: 'notNeeded', code, message: expect.any(String) })
  })
})

describe('when it is not safe to decide', () => {
  test.each([
    ['old reading', { reading: { at: minutesAgo(31) } }, 'staleReading', /31 minutes/],
    ['no reading', { reading: null }, 'staleReading', /no/i],
    ['unplugged sensor', { reading: { moistureRaw: 4095 } }, 'badSensor', /sensor/i],
    ['no weather', { weather: null }, 'noWeather', /weather/i],
    ["yesterday's weather", { weather: { day: '2026-11-11' } }, 'noWeather', /weather/i],
    ['device fault', { deviceState: 'FAULT' }, 'deviceFault', /fault/i],
    ['open job', { hasOpenJob: true }, 'openJob', /job/i],
    ['no tank size', { settings: { tankLitres: null } }, 'setup', /tank/i],
    ['no location', { settings: { location: null } }, 'setup', /location/i],
    ['no area', { plot: { areaM2: null } }, 'setup', /area/i],
    ['no planting date', { plot: { plantingDay: null } }, 'setup', /planting date/i],
    ['planting in the future', { plot: { plantingDay: '2026-11-13' } }, 'setup', /future/i],
  ])('%s', (_name, change, code, message) => {
    expect(decide(change)).toMatchObject({ kind: 'blocked', code, message: expect.stringMatching(message) })
  })
})
