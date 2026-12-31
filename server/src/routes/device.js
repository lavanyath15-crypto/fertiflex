import { Router } from 'express'
import { report, takeNext } from '../jobs.js'
import { moisturePercent } from '../formulas/water.js'
import { Device, Plot, Reading } from '../models.js'
import { checkReadings, checkReport } from '../validate.js'

export function deviceRoutes(now) {
  const router = Router()

  router.post('/readings', async (req, res) => {
    const { state, fault, plots } = checkReadings(req.body)
    const at = now()
    const saved = Object.fromEntries((await Plot.find().lean()).map((p) => [p._id, p]))
    await Reading.insertMany(plots.map((p) => {
      const { soilDry, soilWet } = saved[p.plotId]
      return { ...p, at, moisture: moisturePercent(p.moistureRaw, soilDry, soilWet) }
    }))
    await Device.updateOne({ _id: 'main' }, { state, fault })
    res.json({ ok: true })
  })

  router.get('/jobs/next', async (_req, res) => res.json({ job: await takeNext(now()) }))

  router.post('/jobs/:id/report', async (req, res) => {
    const { status } = await report(req.params.id, checkReport(req.body), now())
    res.json({ ok: true, status })
  })

  return router
}
