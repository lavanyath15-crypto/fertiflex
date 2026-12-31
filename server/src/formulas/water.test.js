import { describe, expect, test } from 'vitest'
import { moisturePercent, waterNeed } from './water.js'

describe('moisturePercent', () => {
  test('dry is 0, halfway is 50, wet is 100', () => {
    expect(moisturePercent(3000, 3000, 1200)).toBe(0)
    expect(moisturePercent(2100, 3000, 1200)).toBe(50)
    expect(moisturePercent(1200, 3000, 1200)).toBe(100)
  })
  test('a reading slightly past either end is clamped', () => {
    expect(moisturePercent(3100, 3000, 1200)).toBe(0)
    expect(moisturePercent(1100, 3000, 1200)).toBe(100)
  })
  test('a reading far outside the calibration means a broken sensor', () => {
    expect(moisturePercent(4095, 3000, 1200)).toBeNull()
    expect(moisturePercent(0, 3000, 1200)).toBeNull()
  })
  test('the very ends of the scale mean unplugged, whatever the calibration', () => {
    expect(moisturePercent(4095, 3800, 800)).toBeNull()
    expect(moisturePercent(4095, 4000, 2000)).toBeNull()
    expect(moisturePercent(0, 3000, 250)).toBeNull()
  })
  test('a missing reading gives null', () => {
    expect(moisturePercent(null, 3000, 1200)).toBeNull()
    expect(moisturePercent(undefined, 3000, 1200)).toBeNull()
  })
})

describe('waterNeed', () => {
  const need = (over) => waterNeed({ et0: 5.2, kc: 1.15, rain: 0, efficiency: 0.9, areaM2: 2, litresToday: 0, ...over })

  test('matches the worked example in the design', () => {
    const r = need()
    expect(r.litres).toBe(13.3)
    expect(r.etc).toBeCloseTo(5.98, 5)
    expect(r.net).toBeCloseTo(5.98, 5)
    expect(r.gross).toBeCloseTo(6.644, 3)
  })
  test('matches the simulator for 100 m2 with no soil water', () => {
    expect(need({ et0: 5, kc: 0.6, areaM2: 100 }).litres).toBe(333.3)
  })
  test('rain above the need gives 0, never a negative', () => {
    expect(need({ et0: 3, kc: 1, rain: 8 })).toMatchObject({ net: 0, gross: 0, litres: 0 })
  })
  test('water already given today is subtracted, down to 0', () => {
    expect(need({ litresToday: 10 }).litres).toBe(3.3)
    expect(need({ litresToday: 50 }).litres).toBe(0)
  })
})
