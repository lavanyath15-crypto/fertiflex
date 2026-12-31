import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { seed } from './db.js'
import { Device, Job, Plot, Settings } from './models.js'
import { freshFarm, startDb, stopDb } from '../test/helpers.js'

beforeAll(startDb)
afterAll(stopDb)
beforeEach(freshFarm)

const job = (extra) => ({ plotId: 'A', day: '2026-11-12', status: 'suggested', litres: 5, suggestedAt: new Date(), expiresAt: new Date(), ...extra })

test('seeding twice keeps two plots and never overwrites edits', async () => {
  await Plot.updateOne({ _id: 'A' }, { areaM2: 7 })
  await Settings.updateOne({}, { tankLitres: 33 })
  await seed()
  expect(await Plot.countDocuments()).toBe(2)
  expect((await Plot.findById('A').lean()).areaM2).toBe(7)
  expect(await Settings.countDocuments()).toBe(1)
  expect((await Settings.findOne().lean()).tankLitres).toBe(33)
  expect(await Device.countDocuments()).toBe(1)
})
test('new plots start with tomato and chilli', async () => {
  expect((await Plot.find().sort('_id').lean()).map((p) => p.crop)).toEqual(['tomato', 'chilli'])
})
test('a plot can only have one open job', async () => {
  await Job.create(job({ openPlot: 'A' }))
  await expect(Job.create(job({ openPlot: 'A' }))).rejects.toMatchObject({ code: 11000 })
  await Job.create(job({ plotId: 'B', openPlot: 'B' }))
})
test('only one job can be active', async () => {
  await Job.create(job({ active: true }))
  await expect(Job.create(job({ active: true }))).rejects.toMatchObject({ code: 11000 })
})
test('closed jobs do not block each other', async () => {
  await Job.create(job())
  await Job.create(job())
  expect(await Job.countDocuments()).toBe(2)
})
