import { expect, test } from 'vitest'
import { farmTime, localDay, minuteOfDay } from './time.js'

const IST = 'Asia/Kolkata'

test('the farm day can differ from the UTC day', () => {
  expect(localDay(new Date('2026-11-11T18:45:00Z'), IST)).toBe('2026-11-12')
})
test('farmTime gives the moment of a clock time on a farm day', () => {
  expect(farmTime('2026-11-12', '18:00', IST).toISOString()).toBe('2026-11-12T12:30:00.000Z')
  expect(farmTime('2026-07-01', '06:00', 'Europe/Berlin').toISOString()).toBe('2026-07-01T04:00:00.000Z')
})
test('minuteOfDay counts from farm midnight', () => {
  expect(minuteOfDay(new Date('2026-11-12T06:05:00+05:30'), IST)).toBe(365)
  expect(minuteOfDay(new Date('2026-11-12T00:00:00+05:30'), IST)).toBe(0)
})
