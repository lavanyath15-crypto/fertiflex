import { Router } from 'express'
import { report, takeNext } from '../jobs.js'
import { Device, Reading } from '../models.js'
import { checkReadings, checkReport } from '../validate.js'

export function deviceRoutes(now) {
  const router = Router()

  router.post('/readings', async (req, res) => {
    const { state, fault, plots } = checkReadings(req.body)
    const at = now()
    await Reading.insertMany(plots.map((p) => ({ ...p, at })))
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
