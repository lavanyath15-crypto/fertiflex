import { decidePlot } from './decide.js'
import { daysBetween } from './formulas/growth.js'
import { Device, Job, Plot, Reading, Settings } from './models.js'
import { farmTime, localDay } from './time.js'
import { getWeather } from './weather.js'

const OPEN = ['suggested', 'approved', 'sent', 'running', 'unknown']
const TWO_HOURS = 2 * 60 * 60_000

// Works out what a plot needs right now, without saving anything.
// `ignoreJobId` leaves one job out, so a job can be checked against itself.
async function decideNow(plotId, now, ignoreJobId = null) {
  const [plot, settings, reading, device] = await Promise.all([
    Plot.findById(plotId).lean(),
    Settings.findById('main').lean(),
    Reading.findOne({ plotId }).sort({ at: -1 }).lean(),
    Device.findById('main').lean(),
  ])
  const { timezone, location } = settings
  const today = localDay(now, timezone)
  const [weather, jobs] = await Promise.all([
    getWeather({ location, timezone, now }),
    Job.find({ plotId, _id: { $ne: ignoreJobId }, day: { $gte: plot.plantingDay ?? today } }).lean(),
  ])

  const litresToday = jobs.filter((j) => j.day === today).reduce((sum, j) => sum + j.litresDelivered, 0)
  const doses = jobs.filter(usedItsDose)
  const lastDoseDay = doses.map((j) => j.day).sort().at(-1)

  const decision = decidePlot({
    plot, crop: settings.crops[plot.crop], settings, weather, reading,
    deviceState: device.state, today, now, litresToday,
    usedDoseKeys: doses.map((j) => j.doseKey),
    daysSinceDose: lastDoseDay ? daysBetween(lastDoseDay, today) : null,
    hasOpenJob: jobs.some((j) => OPEN.includes(j.status)),
  })
  return { decision, today, timezone }
}

// When it is uncertain whether fertilizer reached the plot, the dose counts as given.
function usedItsDose(job) {
  if (!job.doseKey) return false
  if (['done', 'unknown'].includes(job.status)) return true
  return job.status === 'fault' && (job.mlADelivered > 0 || job.mlBDelivered > 0)
}

// Until 18:00, but at least 2 hours, and never past the end of the day.
function suggestionExpiry(now, today, timezone) {
  const usual = Math.max(farmTime(today, '18:00', timezone), +now + TWO_HOURS)
  return new Date(Math.min(usual, farmTime(today, '23:59', timezone)))
}

// `replaces` marks a suggestion that takes the place of a withdrawn one.
export async function checkPlot(plotId, now, { replaces = false } = {}) {
  const { decision, today, timezone } = await decideNow(plotId, now)
  let result = decision
  if (decision.kind === 'job') {
    const { litres, mlA, mlB, doseKey, reasons } = decision
    try {
      await Job.create({
        plotId, day: today, status: 'suggested', litres, mlA, mlB, doseKey, reasons: { ...reasons, replaces },
        suggestedAt: now, expiresAt: suggestionExpiry(now, today, timezone), openPlot: plotId,
      })
    } catch (error) {
      if (error.code !== 11000) throw error
      result = { kind: 'blocked', code: 'openJob', message: 'This plot already has an open job.' }
    }
  }
  const { kind, code = null, message = null } = result
  await Plot.updateOne({ _id: plotId }, { lastDecision: { kind, code, message, at: now } })
  return result
}

// What the plot would need now if this job did not exist.
export async function recheck(job, now) {
  return (await decideNow(job.plotId, now, job._id)).decision
}
