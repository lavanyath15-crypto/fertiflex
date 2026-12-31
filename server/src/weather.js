import { localDay } from './time.js'

const FRESH_MS = 60 * 60_000
const RETRY_MS = 60_000
const TIMEOUT_MS = 5_000

let saved = null // { key, at, weather }
let failed = null // { key, at }
let pending = null // { key, done }

export const clearWeatherCache = () => { saved = failed = pending = null }

// Today's weather for the farm, or null when it is not known for certain.
// Today's saved result is given at once, and refreshed in the background when it
// is old, so that a slow internet connection does not hold up the screens.
export async function getWeather({ location, timezone, now, fetchImpl = fetch }) {
  if (!location) return null
  const today = localDay(now, timezone)
  const key = `${location.lat},${location.lon},${timezone},${today}`
  const usable = saved?.key === key ? saved : null
  if (usable && now - usable.at < FRESH_MS) return usable.weather

  const justFailed = failed?.key === key && now - failed.at < RETRY_MS
  if (pending?.key !== key && !justFailed) refresh(key, now, { location, timezone, today, fetchImpl })
  if (usable) return usable.weather
  return pending?.key === key ? pending.done : null
}

// Starts one request that every caller shares.
function refresh(key, now, request) {
  const mine = { key }
  pending = mine
  mine.done = fetchWeather(request).then(
    (weather) => {
      if (pending === mine) { saved = { key, at: now, weather }; pending = null }
      return weather
    },
    (error) => {
      console.warn(`Weather request failed: ${error.message}`)
      if (pending === mine) { failed = { key, at: now }; pending = null }
      return null
    },
  )
}

async function fetchWeather({ location, timezone, today, fetchImpl }) {
  const query = new URLSearchParams({
    latitude: location.lat,
    longitude: location.lon,
    timezone,
    daily: 'et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max',
    forecast_days: 2,
  })
  const response = await fetchImpl(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`status ${response.status}`)
  const { daily } = await response.json()

  const i = daily.time.indexOf(today)
  const et0 = daily.et0_fao_evapotranspiration[i]
  const rain = daily.precipitation_sum[i]
  if (!Number.isFinite(et0) || !Number.isFinite(rain)) throw new Error("today's values are missing")
  return { day: today, et0, rain, tempMax: daily.temperature_2m_max[i] ?? null }
}
