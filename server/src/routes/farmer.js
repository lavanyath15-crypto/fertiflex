import { Router } from 'express'
import { checkPlot } from '../checks.js'
import { growthOn } from '../formulas/growth.js'
import { missingForFertilizer } from '../formulas/fertilizer.js'
import { moisturePercent } from '../formulas/water.js'
import { approve, reject, resolve } from '../jobs.js'
import { Device, Job, Plot, Reading, Settings } from '../models.js'
import { localDay } from '../time.js'
import { checkPlotInput, checkSettingsInput, InvalidInput } from '../validate.js'
import { getWeather } from '../weather.js'

const OFFLINE_MS = 3 * 60_000
const OPEN = ['suggested', 'approved', 'sent', 'running', 'unknown']

const withId = ({ _id, ...rest }) => ({ id: String(_id), ...rest })
const jobView = ({ openPlot, active, ...job }) => withId(job)
const openJobs = async () => (await Job.find({ status: { $in: OPEN } }).sort({ suggestedAt: 1 }).lean()).map(jobView)
const notFound = (res) => res.status(404).json({ error: { code: 'notFound', message: 'This plot does not exist.' } })

export function farmerRoutes(now) {
  const router = Router()

  router.get('/overview', async (_req, res) => {
    const [settings, plots, device, jobs] = await Promise.all([
      Settings.findById('main').lean(), Plot.find().sort('_id').lean(), Device.findById('main').lean(), openJobs(),
    ])
    const time = now()
    const today = localDay(time, settings.timezone)
    const [weather, readings] = await Promise.all([
      getWeather({ location: settings.location, timezone: settings.timezone, now: time }),
      Promise.all(plots.map((p) => Reading.findOne({ plotId: p._id }).sort({ at: -1 }).lean())),
    ])
    res.json({
      weather,
      device: {
        online: device.lastSeenAt != null && time - device.lastSeenAt <= OFFLINE_MS,
        state: device.state, fault: device.fault, lastSeenAt: device.lastSeenAt,
      },
      plots: plots.map((plot, i) => {
        const reading = readings[i]
        const crop = settings.crops[plot.crop]
        const growth = plot.plantingDay ? growthOn(plot.plantingDay, today, settings) : null
        return {
          id: plot._id, crop: crop.name, demo: !crop.source, day: growth?.day ?? null, stage: growth?.stageName ?? null,
          moisture: reading ? moisturePercent(reading.moistureRaw, plot.soilDry, plot.soilWet) : null,
          threshold: plot.threshold, soilTempC: reading?.soilTempC ?? null,
          readingAgeMin: reading ? Math.floor((time - reading.at) / 60_000) : null,
          lastDecision: plot.lastDecision,
        }
      }),
      openJobs: jobs,
    })
  })

  router.post('/check-now', async (req, res) => {
    const plotId = req.body?.plotId
    if (plotId !== undefined && !['A', 'B'].includes(plotId)) throw new InvalidInput('plotId', 'The plot must be A or B.')
    const results = {}
    for (const id of plotId ? [plotId] : ['A', 'B']) {
      const { kind, code = null, message = null } = await checkPlot(id, now())
      results[id] = { kind, code, message }
    }
    res.json(results)
  })

  router.get('/jobs/open', async (_req, res) => res.json(await openJobs()))
  router.post('/jobs/:id/approve', async (req, res) => res.json(jobView(await approve(req.params.id, now()))))
  router.post('/jobs/:id/reject', async (req, res) => res.json(jobView(await reject(req.params.id, now()))))
  router.post('/jobs/:id/resolve', async (req, res) => {
    if (typeof req.body?.delivered !== 'boolean') throw new InvalidInput('delivered', 'Answer yes or no.')
    res.json(jobView(await resolve(req.params.id, req.body.delivered, now())))
  })

  const plotView = (plot, settings) => ({ ...withId(plot), fertilizerMissing: missingForFertilizer(settings, plot.soilTest) })

  router.get('/plots/:id', async (req, res) => {
    const [plot, settings] = await Promise.all([Plot.findById(req.params.id).lean(), Settings.findById('main').lean()])
    if (!plot) return notFound(res)
    res.json(plotView(plot, settings))
  })
  router.put('/plots/:id', async (req, res) => {
    const [plot, settings] = await Promise.all([Plot.findById(req.params.id).lean(), Settings.findById('main').lean()])
    if (!plot) return notFound(res)
    const values = checkPlotInput(req.body, { plot, settings, now: now() })
    res.json(plotView(await Plot.findByIdAndUpdate(plot._id, { $set: values }, { returnDocument: 'after' }).lean(), settings))
  })

  const settingsView = ({ _id, ...settings }) => settings
  router.get('/settings', async (_req, res) => res.json(settingsView(await Settings.findById('main').lean())))
  router.put('/settings', async (req, res) => {
    const values = checkSettingsInput(req.body, await Settings.findById('main').lean())
    res.json(settingsView(await Settings.findByIdAndUpdate('main', { $set: values }, { returnDocument: 'after' }).lean()))
  })

  return router
}
