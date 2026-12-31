import { describe, expect, test } from 'vitest'
import { fertilizerDose } from './fertilizer.js'
import { DEFAULT_CROPS, DEFAULT_SETTINGS } from './defaults.js'

const medium = { n: 400, p: 15, k: 200 }
const dose = ({ soilTest = medium, ...settings } = {}) =>
  fertilizerDose({
    crop: DEFAULT_CROPS.tomato,
    settings: {
      ...DEFAULT_SETTINGS,
      pumpMlPerSec: { a: 2, b: 2 },
      minDoseMl: 5,
      stockA: { n: 31 },
      stockB: { p: 52, k: 34 },
      ...settings,
    },
    soilTest,
    areaM2: 2,
    stageIndex: 1,
  })
const noDose = (note) => ({ mlA: 0, mlB: 0, note: expect.stringMatching(note) })

describe('fertilizerDose', () => {
  test('stock A covers N, and stock B stops at whichever of P and K is met first', () => {
    expect(dose()).toMatchObject({ mlA: 43.2, mlB: 9.6, note: '' })
  })
  test('grams needed are reported', () => {
    const { grams } = dose()
    expect(grams.n).toBeCloseTo(1.34, 3)
    expect(grams.p).toBeCloseTo(0.5, 3)
    expect(grams.k).toBeCloseTo(0.67, 3)
  })
  test('the nutrient left short is shown in grams', () => {
    expect(dose().shortfall.p).toBeCloseTo(0, 2)
    expect(dose().shortfall.k).toBeCloseTo(0.343, 2)
  })
  test('K limits stock B when the stock is rich in K', () => {
    const r = dose({ stockB: { p: 20, k: 60 } })
    expect(r.mlB).toBe(11.2)
    expect(r.shortfall.p).toBeGreaterThan(0.2)
  })
  test('low soil N gives 1.25 times, high gives 0.75 times', () => {
    expect(dose({ soilTest: { ...medium, n: 200 } }).mlA).toBe(54)
    expect(dose({ soilTest: { ...medium, n: 600 } }).mlA).toBe(32.4)
  })
  test('values exactly on a soil limit count as medium', () => {
    expect(dose({ soilTest: { ...medium, n: 280 } }).mlA).toBe(43.2)
    expect(dose({ soilTest: { ...medium, n: 560 } }).mlA).toBe(43.2)
  })
  test('a dose too small for the pump gives none and suggests a weaker stock', () => {
    expect(dose({ minDoseMl: 10 })).toMatchObject(noDose(/weaker stock/i))
  })
  test('missing setup gives no dose and says what to add', () => {
    expect(dose({ stockA: { n: null } })).toMatchObject(noDose(/stock A/))
    expect(dose({ stockB: { p: 52, k: null } })).toMatchObject(noDose(/stock B/))
    expect(dose({ pumpMlPerSec: { a: null, b: 2 } })).toMatchObject(noDose(/pump/i))
    expect(dose({ minDoseMl: null })).toMatchObject(noDose(/smallest/i))
    expect(dose({ soilTest: null })).toMatchObject(noDose(/soil test/i))
    expect(dose({ soilTest: { n: 400, p: null, k: 200 } })).toMatchObject(noDose(/soil test/i))
  })
})
