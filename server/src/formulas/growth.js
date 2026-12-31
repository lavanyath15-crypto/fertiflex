export const STAGES = ['vegetative', 'flowering', 'fruiting']

const DAY_MS = 86_400_000
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)

// Days are 'YYYY-MM-DD'. Each stage's doses are spread evenly over its days, and
// doseKey names the dose that is due, so one dose can never be given twice.
export function growthOn(plantingDay, today, { stageDays, dosesPerStage }) {
  const day = daysBetween(plantingDay, today)
  if (!(day >= 0)) return null

  const lastDay = [stageDays[0], stageDays[0] + stageDays[1], stageDays[0] + stageDays[1] + stageDays[2]]
  const stageIndex = day <= lastDay[0] ? 0 : day <= lastDay[1] ? 1 : 2
  const stageName = STAGES[stageIndex]
  if (day > lastDay[2]) return { day, stageIndex, stageName, doseKey: null }

  const firstDay = stageIndex === 0 ? 0 : lastDay[stageIndex - 1] + 1
  const slot = Math.floor((day - firstDay) / (stageDays[stageIndex] / dosesPerStage))
  return { day, stageIndex, stageName, doseKey: `${stageName}-${Math.min(slot, dosesPerStage - 1)}` }
}
