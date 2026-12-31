import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { checkPlot } from './checks.js'
import { approve, reject } from './jobs.js'
import { Job, Plot } from './models.js'
import { tick } from './scheduler.js'
import { addReading, at, freshFarm, jobsOf, startDb, stopDb } from '../test/helpers.js'

beforeAll(startDb)
afterAll(stopDb)
beforeEach(freshFarm)

const both = async (time, over) => { await addReading('A', at(time), over); await addReading('B', at(time), over) }

test('nothing before 6:00, then both plots once', async () => {
  await both('05:50')
  await tick(at('05:59'))
  expect(await Job.countDocuments()).toBe(0)
  await tick(at('06:00'))
  await tick(at('06:01'))
  expect(await Job.countDocuments()).toBe(2)
})
test('if the laptop was asleep at 6:00, the check runs when it wakes', async () => {
  await both('09:29')
  await tick(at('09:30'))
  expect(await Job.countDocuments()).toBe(2)
})
test('a check that was blocked by an old reading is tried again', async () => {
  await both('05:00')
  await tick(at('06:00'))
  expect(await Job.countDocuments()).toBe(0)
  expect((await Plot.findById('A').lean()).lastDecision.code).toBe('staleReading')
  await both('06:09')
  await tick(at('06:10'))
  expect(await Job.countDocuments()).toBe(2)
})
test('no first check of the day after 18:00', async () => {
  await both('18:29')
  await tick(at('18:30'))
  expect(await Job.countDocuments()).toBe(0)
})
test('after a rejection there is no new suggestion that day', async () => {
  await addReading('A', at('06:00'))
  await tick(at('06:00'))
  await reject((await jobsOf('A'))[0]._id, at('06:05'))
  await tick(at('06:06'))
  expect(await jobsOf('A')).toHaveLength(1)
})
test('rejecting a manual job from before 6:00 also counts for the day', async () => {
  await addReading('A', at('05:50'))
  await checkPlot('A', at('05:50'))
  await tick(at('06:00'))
  await reject((await jobsOf('A'))[0]._id, at('06:05'))
  await tick(at('06:06'))
  expect(await jobsOf('A')).toHaveLength(1)
})
test('a suggestion is withdrawn when the soil becomes wet', async () => {
  await addReading('A', at('06:00'))
  await tick(at('06:00'))
  await addReading('A', at('08:00'), { moisture: 75 })
  await tick(at('08:01'))
  expect((await jobsOf('A'))[0].status).toBe('withdrawn')
  expect((await Plot.findById('A').lean()).lastDecision.code).toBe('wet')
})
test('an approved job is withdrawn too when the soil becomes wet', async () => {
  await addReading('A', at('06:00'))
  await tick(at('06:00'))
  const [job] = await jobsOf('A')
  await approve(job._id, at('06:01'))
  await addReading('A', at('06:10'), { moisture: 75 })
  await tick(at('06:11'))
  expect((await jobsOf('A'))[0].status).toBe('withdrawn')
})
test('the next morning is checked again', async () => {
  await addReading('A', at('06:00'), { moisture: 75 })
  await tick(at('06:00'))
  await addReading('A', at('06:00', '2026-11-13'))
  await tick(at('06:00', '2026-11-13'))
  expect(await jobsOf('A')).toHaveLength(1)
})
