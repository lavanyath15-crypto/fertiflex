// Farm-time helpers. A "day" is always 'YYYY-MM-DD' in the farm's time zone.
function partsOf(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date)
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]))
}

export function localDay(date, timezone) {
  const { year, month, day } = partsOf(date, timezone)
  return `${year}-${month}-${day}`
}

export function localClock(date, timezone) {
  const { hour, minute } = partsOf(date, timezone)
  return `${hour}:${minute}`
}

export function minuteOfDay(date, timezone) {
  const { hour, minute } = partsOf(date, timezone)
  return Number(hour) * 60 + Number(minute)
}

// The moment when farm clocks show `clock` ('HH:MM') on `day`.
export function farmTime(day, clock, timezone) {
  const asUtc = Date.parse(`${day}T${clock}:00Z`)
  const { year, month, day: d, hour, minute } = partsOf(new Date(asUtc), timezone)
  const offset = Date.parse(`${year}-${month}-${d}T${hour}:${minute}:00Z`) - asUtc
  return new Date(asUtc - offset)
}
