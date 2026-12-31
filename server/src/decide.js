import { growthOn } from './formulas/growth.js'
import { moisturePercent, waterNeed } from './formulas/water.js'
import { fertilizerDose } from './formulas/fertilizer.js'
import { round1 } from './formulas/round.js'

export const MAX_READING_AGE_MIN = 30
const MIN_JOB_LITRES = 1

const blocked = (code, message) => ({ kind: 'blocked', code, message })
const notNeeded = (code, message) => ({ kind: 'notNeeded', code, message })

// Decides what one plot needs. Everything it depends on is passed in.
export function decidePlot({
  plot, crop, settings, weather, reading, deviceState, today, now, litresToday, usedDoseKeys, daysSinceDose, hasOpenJob,
}) {
  const missing = []
  if (!(plot.areaM2 > 0)) missing.push('plot area')
  if (!plot.plantingDay) missing.push('planting date')
  if (!(settings.tankLitres > 0)) missing.push('tank volume')
  if (!settings.location) missing.push('farm location')
  if (missing.length) return blocked('setup', `Add the ${missing.join(', ')} first.`)

  const growth = growthOn(plot.plantingDay, today, settings)
  if (!growth) return blocked('setup', 'The planting date is in the future.')

  if (hasOpenJob) return blocked('openJob', 'This plot already has an open job.')
  if (deviceState === 'FAULT') return blocked('deviceFault', 'The machine has a fault. Clear it at the machine first.')

  if (!reading) return blocked('staleReading', 'There is no moisture reading yet.')
  const ageMin = Math.floor((now - reading.at) / 60_000)
  if (ageMin > MAX_READING_AGE_MIN) {
    return blocked('staleReading', `The last moisture reading is ${ageMin} minutes old.`)
  }
  const moisture = moisturePercent(reading.moistureRaw, plot.soilDry, plot.soilWet)
  if (moisture == null) {
    return blocked('badSensor', 'The moisture sensor is outside its calibrated range. Check its wiring.')
  }
  if (!weather || weather.day !== today) return blocked('noWeather', "Today's weather is not available.")

  if (moisture >= plot.threshold) {
    return notNeeded('wet', `The soil is already wet: ${moisture}%, and the limit is ${plot.threshold}%.`)
  }
  const kc = crop.kc[growth.stageIndex]
  const need = waterNeed({
    et0: weather.et0, kc, rain: weather.rain, efficiency: settings.efficiency, areaM2: plot.areaM2, litresToday,
  })
  if (need.litres < MIN_JOB_LITRES) {
    return notNeeded('noNeed', litresToday > 0
      ? 'This plot has had enough water today.'
      : 'Expected rain covers what the crop needs today.')
  }

  const litres = Math.min(need.litres, settings.tankLitres)
  const fertilizer = decideFertilizer({ plot, crop, settings, weather, reading, growth, usedDoseKeys, daysSinceDose })

  return {
    kind: 'job',
    litres,
    remainingLitres: round1(need.litres - litres),
    mlA: fertilizer.mlA,
    mlB: fertilizer.mlB,
    doseKey: fertilizer.mlA > 0 ? growth.doseKey : null,
    reasons: {
      day: growth.day,
      stage: growth.stageName,
      et0: weather.et0,
      kc,
      etc: need.etc,
      rain: weather.rain,
      gross: need.gross,
      moisture,
      threshold: plot.threshold,
      litresNeeded: need.litres,
      fertilizerNote: fertilizer.note,
      shortfall: fertilizer.shortfall,
    },
  }
}

function decideFertilizer({ plot, crop, settings, weather, reading, growth, usedDoseKeys, daysSinceDose }) {
  const none = (note) => ({ mlA: 0, mlB: 0, note, shortfall: { p: 0, k: 0 } })

  if (!growth.doseKey) return none('The fertilizer season for this crop is over.')
  if (usedDoseKeys.includes(growth.doseKey)) return none('The current fertilizer dose was already given.')
  // Without this gap, a dose late in one slot could be followed by one the next day.
  const minGapDays = Math.floor(settings.stageDays[growth.stageIndex] / settings.dosesPerStage / 2) + 1
  if (daysSinceDose != null && daysSinceDose < minGapDays) {
    const ago = daysSinceDose === 0 ? 'today' : `${daysSinceDose} day${daysSinceDose === 1 ? '' : 's'} ago`
    return none(`The last fertilizer dose was given ${ago}.`)
  }
  if (weather.rain > settings.rainHoldMm) return none(`Fertilizer is on hold: ${weather.rain} mm of rain is expected.`)
  if (reading.soilTempC != null && reading.soilTempC < settings.coldHoldC) {
    return none(`Fertilizer is on hold: the soil is cold (${reading.soilTempC} °C).`)
  }

  const dose = fertilizerDose({ crop, settings, soilTest: plot.soilTest, areaM2: plot.areaM2, stageIndex: growth.stageIndex })
  if (dose.mlA > 0 && reading.soilTempC == null) return { ...dose, note: 'Soil temperature was not checked.' }
  return dose
}
