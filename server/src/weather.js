import { localDay } from './time.js'

const FRESH_MS = 60 * 60_000
let saved = null // { key, at, weather }

export const clearWeatherCache = () => { saved = null }

// Today's weather for the farm, or null when it is not known for certain.
export async function getWeather({ location, timezone, now, fetchImpl = fetch }) {
  if (!location) return null
  const today = localDay(now, timezone)
  const key = `${location.lat},${location.lon},${timezone}`
  const usable = saved?.key === key && saved.weather.day === today ? saved : null
  if (usable && now - usable.at < FRESH_MS) return usable.weather

  try {
    const weather = await fetchWeather({ location, timezone, today, fetchImpl })
    saved = { key, at: now, weather }
    return weather
  } catch (error) {
    console.warn(`Weather request failed: ${error.message}`)
    return usable?.weather ?? null
  }
}

async function fetchWeather({ location, timezone, today, fetchImpl }) {
  const query = new URLSearchParams({
    latitude: location.lat,
    longitude: location.lon,
    timezone,
    daily: 'et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max',
    forecast_days: 2,
  })
  const response = await fetchImpl(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`status ${response.status}`)
  const { daily } = await response.json()

  const i = daily.time.indexOf(today)
  const et0 = daily.et0_fao_evapotranspiration[i]
  const rain = daily.precipitation_sum[i]
  if (!Number.isFinite(et0) || !Number.isFinite(rain)) throw new Error("today's values are missing")
  return { day: today, et0, rain, tempMax: daily.temperature_2m_max[i] ?? null }
}
