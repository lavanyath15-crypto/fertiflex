// Farm-time helpers. A "day" is always 'YYYY-MM-DD' in the farm's time zone.
export function localDay(date, timezone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}
