import { localDay } from './time.js'

export class InvalidInput extends Error {
  constructor(field, message) {
    super(message)
    this.field = field
  }
}

const fail = (field, message) => { throw new InvalidInput(field, message) }

export function number(value, field, { min = -Infinity, above = -Infinity, max = Infinity, whole = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(field, 'Enter a number.')
  if (value < min) fail(field, `Enter ${min} or more.`)
  if (value <= above) fail(field, `Enter a number above ${above}.`)
  if (value > max) fail(field, `Enter ${max} or less.`)
  if (whole && !Number.isInteger(value)) fail(field, 'Enter a whole number.')
  return value
}

const orNull = (check) => (value, field) => (value === null ? null : check(value, field))
const num = (rules) => (value, field) => number(value, field, rules)

// Checks an object that must have exactly these parts.
const object = (parts) => (value, field) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(field, 'Fill in this section.')
  return Object.fromEntries(Object.entries(parts).map(([key, check]) => [key, check(value[key], `${field}.${key}`)]))
}

const threeOf = (rules) => (value, field) => {
  if (!Array.isArray(value) || value.length !== 3) fail(field, 'Enter a number for each of the three stages.')
  return value.map((v) => number(v, field, rules))
}

const range = (value, field) => {
  if (!Array.isArray(value) || value.length !== 2) fail(field, 'Enter a low and a high limit.')
  const [low, high] = value.map((v) => number(v, field, { min: 0 }))
  if (low >= high) fail(field, 'The low limit must be below the high limit.')
  return [low, high]
}

const text = (value, field, max) => {
  if (typeof value !== 'string' || value.length > max) fail(field, `Enter up to ${max} characters.`)
  return value.trim()
}

// Checks only the fields that were sent, and drops any that are not listed.
function pick(body, checks) {
  if (!body || typeof body !== 'object') fail('', 'Nothing was sent.')
  const sent = Object.keys(checks).filter((key) => Object.hasOwn(body, key))
  return Object.fromEntries(sent.map((key) => [key, checks[key](body[key], key)]))
}

function realDay(value, field) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null
  if (!date || Number.isNaN(+date) || date.toISOString().slice(0, 10) !== value) fail(field, 'Enter a real date.')
  return value
}

function plantingDay(today) {
  return (value, field) => {
    realDay(value, field)
    if (value > today) fail(field, 'The planting date cannot be in the future.')
    return value
  }
}

export function checkPlotInput(body, { plot, settings, now }) {
  const nutrients = object({ n: num({ min: 0 }), p: num({ min: 0 }), k: num({ min: 0 }) })
  const values = pick(body, {
    crop: (v, f) => (typeof v === 'string' && Object.hasOwn(settings.crops, v) ? v : fail(f, 'Choose a crop from the list.')),
    areaM2: num({ above: 0, max: 100_000 }),
    plantingDay: plantingDay(localDay(now, settings.timezone)),
    soilTest: orNull(nutrients),
    threshold: num({ min: 1, max: 100 }),
    soilDry: num({ min: 100, max: 4000 }),
    soilWet: num({ min: 100, max: 4000 }),
  })
  const { soilDry, soilWet } = { ...plot, ...values }
  if (soilDry - soilWet < 300) fail('soilWet', 'The wet number must be at least 300 below the dry number.')
  return values
}

const nutrientShare = object({ n: num({ min: 0, max: 1 }), p: num({ min: 0, max: 1 }), k: num({ min: 0, max: 1 }) })
const cropShape = object({
  name: (v, f) => text(v, f, 40),
  kc: threeOf({ above: 0, max: 2 }),
  season: object({ n: num({ min: 0 }), p: num({ min: 0 }), k: num({ min: 0 }) }),
  source: (v, f) => text(v, f, 200),
})

export function checkSettingsInput(body, stored) {
  return pick(body, {
    timezone: (v, f) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: text(v, f, 60) })
        return v
      } catch {
        return fail(f, 'Enter a time zone such as Asia/Kolkata.')
      }
    },
    location: (v, f) => {
      const valid = v && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180
      if (!valid || typeof v.lat !== 'number' || typeof v.lon !== 'number') {
        fail(f, 'Enter a latitude from -90 to 90 and a longitude from -180 to 180.')
      }
      return { lat: v.lat, lon: v.lon }
    },
    efficiency: num({ above: 0, max: 1 }),
    basal: nutrientShare,
    stageShare: (v, f) => {
      const shares = threeOf({ min: 0, max: 1 })(v, f)
      if (Math.abs(shares[0] + shares[1] + shares[2] - 1) > 0.001) fail(f, 'The three stage shares must add up to 100%.')
      return shares
    },
    dosesPerStage: num({ min: 1, max: 60, whole: true }),
    stageDays: threeOf({ min: 1, max: 365, whole: true }),
    rainHoldMm: num({ min: 0 }),
    coldHoldC: num({ min: -10, max: 40 }),
    soilLimits: object({ n: range, p: range, k: range }),
    tankLitres: orNull(num({ above: 0 })),
    pumpMlPerSec: object({ a: orNull(num({ above: 0 })), b: orNull(num({ above: 0 })) }),
    minDoseMl: orNull(num({ above: 0 })),
    stockA: object({ n: orNull(num({ min: 0 })) }),
    stockB: object({ p: orNull(num({ min: 0 })), k: orNull(num({ min: 0 })) }),
    crops: (v, f) => {
      const crops = object(Object.fromEntries(Object.keys(stored.crops).map((key) => [key, cropShape])))(v, f)
      for (const [key, crop] of Object.entries(crops)) {
        const numbers = ({ kc, season }) => JSON.stringify([kc, season.n, season.p, season.k])
        if (!crop.source && numbers(crop) !== numbers(stored.crops[key])) {
          fail(`crops.${key}.source`, 'Say where these numbers come from.')
        }
      }
      return crops
    },
  })
}

// An empty filter means "everything".
export function checkHistoryQuery({ type, plot = '', from = '', to = '' }) {
  if (!['readings', 'jobs', 'faults'].includes(type)) fail('type', 'Choose readings, jobs or faults.')
  if (!['', 'A', 'B'].includes(plot)) fail('plot', 'The plot must be A or B.')
  if (from !== '') realDay(from, 'from')
  if (to !== '') realDay(to, 'to')
  if (from && to && from > to) fail('from', 'The first day must not be after the last day.')
  return { type, plot, from, to }
}

// 85 is what the probe says before its first measurement, and -127 means unplugged.
const cleanSoilTemp = (value) => (typeof value === 'number' && value > -40 && value < 80 ? value : null)

const STATES = ['IDLE', 'FAULT', 'CHECK', 'FILL', 'DOSE', 'STIR', 'DOSE CHECK', 'DELIVER', 'METER', 'FLUSH', 'COMPLETE']
const stateName = (v, f) => (STATES.includes(v) ? v : fail(f, `The state must be one of: ${STATES.join(', ')}.`))
const stepName = (v, f) => text(v, f, 30) || fail(f, 'Say what the machine is doing.')
const faultText = orNull((v, f) => text(v, f, 200))

export function checkReadings(body) {
  const { state, fault = null, plots } = pick(body, {
    state: stateName,
    fault: faultText,
    plots: (v, f) => {
      if (!Array.isArray(v) || v.length > 2) fail(f, 'Send a list of up to two plots.')
      return v.map((p) => {
        if (p?.plot !== 'A' && p?.plot !== 'B') fail(f, 'The plot must be A or B.')
        return { plotId: p.plot, moistureRaw: orNull(num({ min: 0, max: 4095 }))(p.moistureRaw ?? null, f), soilTempC: cleanSoilTemp(p.soilTempC) }
      })
    },
  })
  if (!state) fail('state', 'Say what the machine is doing.')
  if (!plots) fail('plots', 'Send the plot readings.')
  return { state, fault, plots }
}

export function checkReport(body) {
  const amount = num({ min: 0, max: 100_000 })
  return object({
    step: stepName,
    litres: amount,
    mlA: amount,
    mlB: amount,
    result: (v, f) => ([null, 'done', 'fault'].includes(v ?? null) ? v ?? null : fail(f, 'The result must be done or fault.')),
    fault: (v, f) => faultText(v ?? null, f),
  })(body, 'report')
}
