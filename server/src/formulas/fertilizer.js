import { round1 } from './round.js'

const NUTRIENTS = ['n', 'p', 'k']

// Everything still missing before fertilizer can be used. Empty means ready.
export function missingForFertilizer(settings, soilTest) {
  const { stockA, stockB, pumpMlPerSec, minDoseMl } = settings
  const missing = []
  if (!(stockA.n > 0)) missing.push('strength of stock A')
  if (stockB.p == null || stockB.k == null || !(stockB.p > 0 || stockB.k > 0)) missing.push('strength of stock B')
  if (!(pumpMlPerSec.a > 0 && pumpMlPerSec.b > 0)) missing.push('pump calibration')
  if (!(minDoseMl > 0)) missing.push('smallest reliable dose')
  if (!soilTest || NUTRIENTS.some((x) => soilTest[x] == null)) missing.push('soil test')
  return missing
}

function soilFactor(value, [low, high]) {
  if (value < low) return 1.25
  return value > high ? 0.75 : 1
}

export function fertilizerDose({ crop, settings, soilTest, areaM2, stageIndex }) {
  const none = (note, grams = { n: 0, p: 0, k: 0 }) => ({ mlA: 0, mlB: 0, grams, shortfall: { p: 0, k: 0 }, note })

  const missing = missingForFertilizer(settings, soilTest)
  if (missing.length) return none(`Fertilizer is off until you add: ${missing.join(', ')}.`)

  const { basal, stageShare, dosesPerStage, soilLimits, stockA, stockB, minDoseMl } = settings
  const grams = Object.fromEntries(
    NUTRIENTS.map((x) => {
      const seasonKgPerHa = crop.season[x] * soilFactor(soilTest[x], soilLimits[x]) * (1 - basal[x])
      const doseKgPerHa = (seasonKgPerHa * stageShare[stageIndex]) / dosesPerStage
      return [x, ((doseKgPerHa * areaM2) / 10_000) * 1000]
    }),
  )

  const mlA = (grams.n / stockA.n) * 1000
  // The smaller volume, so that neither P nor K is ever overdosed.
  const mlB = Math.min(...['p', 'k'].filter((x) => stockB[x] > 0).map((x) => (grams[x] / stockB[x]) * 1000))

  const smallest = Math.min(mlA, mlB)
  if (smallest < minDoseMl) {
    return none(`This dose (${round1(smallest)} ml) is too small for the pump to measure. Use a weaker stock.`, grams)
  }

  const short = (x) => Math.max(0, grams[x] - (mlB * stockB[x]) / 1000)
  return { mlA: round1(mlA), mlB: round1(mlB), grams, shortfall: { p: short('p'), k: short('k') }, note: '' }
}
