import { describe, expect, test } from 'vitest'
import { growthOn } from './growth.js'
import { DEFAULT_SETTINGS as S } from './defaults.js'

describe('growthOn', () => {
  test('day 30 is still vegetative', () => {
    expect(growthOn('2026-10-01', '2026-10-31', S)).toMatchObject({ day: 30, stageName: 'vegetative', doseKey: 'vegetative-7' })
  })
  test('day 31 starts flowering with its first dose', () => {
    expect(growthOn('2026-10-01', '2026-11-01', S).doseKey).toBe('flowering-0')
  })
  test('day 42 is in the third flowering dose', () => {
    expect(growthOn('2026-10-01', '2026-11-12', S)).toMatchObject({ day: 42, stageIndex: 1, doseKey: 'flowering-2' })
  })
  test('day 61 starts fruiting and day 120 is its last dose', () => {
    expect(growthOn('2026-10-01', '2026-12-01', S).doseKey).toBe('fruiting-0')
    expect(growthOn('2026-10-01', '2027-01-29', S)).toMatchObject({ day: 120, doseKey: 'fruiting-7' })
  })
  test('after day 120 the crop is fruiting but has no more doses', () => {
    expect(growthOn('2026-10-01', '2027-02-01', S)).toMatchObject({ stageName: 'fruiting', stageIndex: 2, doseKey: null })
  })
  test('a planting date in the future gives null', () => {
    expect(growthOn('2026-10-10', '2026-10-01', S)).toBeNull()
  })
})
