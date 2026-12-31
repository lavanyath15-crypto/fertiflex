import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { checkPlot } from './checks.js'
import { approve, reject, report, resolve, sweep, takeNext } from './jobs.js'
import { Device, Job, Plot, Settings } from './models.js'
import { addReading, at, freshFarm, jobsOf, startDb, stopDb } from '../test/helpers.js'

beforeAll(startDb)
afterAll(stopDb)
beforeEach(freshFarm)

const DONE = { step: 'COMPLETE', litres: 13.3, mlA: 43.2, mlB: 9.6, result: 'done', fault: null }

async function suggest(time = '06:00', plotId = 'A') {
  await addReading(plotId, at(time))
  await checkPlot(plotId, at(time))
  return (await jobsOf(plotId)).at(-1)
}
async function sent(time = '06:00', plotId = 'A') {
  const job = await suggest(time, plotId)
  await approve(job._id, at(time))
  await takeNext(at(time))
  return job
}
const status = async (job) => (await Job.findById(job._id).lean()).status

describe('suggesting', () => {
  test('saves the job with its reasons', async () => {
    expect(await suggest()).toMatchObject({
      plotId: 'A', day: '2026-11-12', status: 'suggested', litres: 13.3, mlA: 43.2, mlB: 9.6, doseKey: 'flowering-2',
      reasons: { moisture: 28, stage: 'flowering' },
    })
  })
  test.each([['06:00', '18:00'], ['20:00', '22:00'], ['23:00', '23:59']])('made at %s, it expires at %s', async (made, expires) => {
    expect((await suggest(made)).expiresAt).toEqual(at(expires))
  })
  test('saves the reason when there is no job', async () => {
    await addReading('A', at('06:00'), { moisture: 70 })
    await checkPlot('A', at('06:00'))
    expect(await jobsOf('A')).toHaveLength(0)
    expect((await Plot.findById('A').lean()).lastDecision).toMatchObject({ kind: 'notNeeded', code: 'wet' })
  })
  test('two checks at once make one job', async () => {
    await addReading('A', at('06:00'))
    await Promise.all([checkPlot('A', at('06:00')), checkPlot('A', at('06:00'))])
    expect(await jobsOf('A')).toHaveLength(1)
  })
})

describe('approving', () => {
  test('gives the machine 30 minutes to collect the job', async () => {
    const job = await suggest()
    await approve(job._id, at('06:10'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'approved', expiresAt: at('06:40') })
  })
  test('twice at once succeeds once', async () => {
    const job = await suggest()
    const results = await Promise.allSettled([approve(job._id, at('06:01')), approve(job._id, at('06:01'))])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((r) => r.status === 'rejected').reason.code).toBe('notSuggested')
    expect(await Job.countDocuments()).toBe(1)
  })
  test('is refused and withdrawn when the soil is now wet', async () => {
    const job = await suggest()
    await addReading('A', at('07:00'), { moisture: 65 })
    await expect(approve(job._id, at('07:00'))).rejects.toMatchObject({ code: 'wet' })
    expect(await status(job)).toBe('withdrawn')
  })
  test('is refused but kept when the reading is old', async () => {
    const job = await suggest()
    await expect(approve(job._id, at('07:00'))).rejects.toMatchObject({ code: 'staleReading' })
    expect(await status(job)).toBe('suggested')
  })
  test('is replaced by a water-only job when fertilizer is now on hold', async () => {
    const job = await suggest()
    await addReading('A', at('07:00'), { soilTempC: 12 })
    await expect(approve(job._id, at('07:00'))).rejects.toMatchObject({ code: 'changed' })
    const [old, fresh] = await jobsOf('A')
    expect(old.status).toBe('withdrawn')
    expect(fresh).toMatchObject({ status: 'suggested', litres: 13.3, mlA: 0, mlB: 0 })
  })
  test('is replaced when the stock was made stronger after the suggestion', async () => {
    const job = await suggest()
    await Settings.updateOne({}, { stockA: { n: 62 } })
    await expect(approve(job._id, at('06:01'))).rejects.toMatchObject({ code: 'changed' })
    expect((await jobsOf('A')).at(-1)).toMatchObject({ status: 'suggested', mlA: 21.6 })
  })
  test('is refused after the suggestion expired', async () => {
    const job = await suggest()
    await addReading('A', at('18:00'))
    await expect(approve(job._id, at('18:00'))).rejects.toMatchObject({ code: 'expired' })
  })
  test('an unknown job gives notFound', async () => {
    await expect(approve('665f00000000000000000000', at('06:00'))).rejects.toMatchObject({ code: 'notFound' })
  })
})

describe('rejecting', () => {
  test('closes the job, and a manual check can suggest again', async () => {
    const job = await suggest()
    await reject(job._id, at('06:05'))
    expect(await status(job)).toBe('rejected')
    expect((await checkPlot('A', at('06:06'))).kind).toBe('job')
  })
  test('works after approval while the machine has not collected it', async () => {
    const job = await suggest()
    await approve(job._id, at('06:00'))
    await reject(job._id, at('06:01'))
    expect(await takeNext(at('06:02'))).toBeNull()
  })
  test('is refused once the machine has the job', async () => {
    const job = await sent()
    await expect(reject(job._id, at('06:01'))).rejects.toMatchObject({ code: 'tooLate' })
  })
})

describe('handing a job to the machine', () => {
  test('gives the amounts and the seconds left, and no pin numbers', async () => {
    const job = await suggest()
    await approve(job._id, at('06:00'))
    expect(await takeNext(at('06:10'))).toEqual({
      id: String(job._id), plot: 'A', litres: 13.3, mlA: 43.2, mlB: 9.6, expiresInSeconds: 1200,
    })
  })
  test('never gives an unapproved job', async () => {
    await suggest()
    expect(await takeNext(at('06:01'))).toBeNull()
  })
  test('gives a job once, even to requests at the same moment', async () => {
    const job = await suggest()
    await approve(job._id, at('06:00'))
    const results = await Promise.all([takeNext(at('06:01')), takeNext(at('06:01'))])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await takeNext(at('06:02'))).toBeNull()
  })
  test('gives one plot at a time, first approved first', async () => {
    const a = await suggest('06:00', 'A')
    const b = await suggest('06:00', 'B')
    await approve(b._id, at('06:01'))
    await approve(a._id, at('06:02'))
    expect((await takeNext(at('06:03'))).plot).toBe('B')
    expect(await takeNext(at('06:03'))).toBeNull()
    await report(b._id, DONE, at('06:10'))
    expect((await takeNext(at('06:11'))).plot).toBe('A')
  })
  test('refuses a job approved 31 minutes ago', async () => {
    const job = await suggest()
    await approve(job._id, at('06:00'))
    expect(await takeNext(at('06:31'))).toBeNull()
    await sweep(at('06:31'))
    expect(await status(job)).toBe('expired')
  })
  test('gives nothing while the machine has a fault', async () => {
    const job = await suggest()
    await approve(job._id, at('06:00'))
    await Device.updateOne({}, { state: 'FAULT' })
    expect(await takeNext(at('06:01'))).toBeNull()
  })
})

describe('checking again when the machine collects a job', () => {
  test('a late "done" for a job the farmer thought had failed stops the job that replaced it', async () => {
    const first = await sent()
    await sweep(at('06:06'))
    await resolve(first._id, false, at('06:07'))
    await checkPlot('A', at('06:08'))
    const second = (await jobsOf('A')).at(-1)
    await approve(second._id, at('06:09'))
    await report(first._id, DONE, at('06:15'))
    expect(await takeNext(at('06:15'))).toBeNull()
    expect(await status(second)).toBe('withdrawn')
  })
  test('a late fault with fertilizer dosed replaces the approved job by water only', async () => {
    const first = await sent()
    await sweep(at('06:06'))
    await resolve(first._id, false, at('06:07'))
    await checkPlot('A', at('06:08'))
    await approve((await jobsOf('A')).at(-1)._id, at('06:09'))
    await report(first._id, { step: 'DELIVER', litres: 0, mlA: 43.2, mlB: 9.6, result: 'fault', fault: 'No flow' }, at('06:15'))
    await Device.updateOne({}, { state: 'IDLE', fault: null })
    expect(await takeNext(at('06:16'))).toBeNull()
    expect((await jobsOf('A')).at(-1)).toMatchObject({ status: 'suggested', litres: 13.3, mlA: 0, reasons: { replaces: true } })
  })
  test('a stronger stock saved after approval stops the old dose', async () => {
    const job = await suggest()
    await approve(job._id, at('06:01'))
    await Settings.updateOne({}, { stockA: { n: 62 } })
    expect(await takeNext(at('06:02'))).toBeNull()
    expect(await status(job)).toBe('withdrawn')
    expect((await jobsOf('A')).at(-1)).toMatchObject({ status: 'suggested', mlA: 21.6 })
  })
  test('soil that became wet stops the job', async () => {
    const job = await suggest()
    await approve(job._id, at('06:01'))
    await addReading('A', at('06:05'), { moisture: 80 })
    expect(await takeNext(at('06:06'))).toBeNull()
    expect(await status(job)).toBe('withdrawn')
  })
  test('an old reading holds the job back but does not close it', async () => {
    await addReading('A', at('06:00'))
    await checkPlot('A', at('06:20'))
    const job = (await jobsOf('A')).at(-1)
    await approve(job._id, at('06:20'))
    expect(await takeNext(at('06:35'))).toBeNull()
    expect(await status(job)).toBe('approved')
    await addReading('A', at('06:36'))
    expect((await takeNext(at('06:36'))).id).toBe(String(job._id))
  })
  test('one plot being stopped does not hold up the other', async () => {
    const a = await suggest('06:00', 'A')
    const b = await suggest('06:00', 'B')
    await approve(a._id, at('06:01'))
    await approve(b._id, at('06:02'))
    await addReading('A', at('06:05'), { moisture: 80 })
    expect((await takeNext(at('06:06'))).plot).toBe('B')
  })
})

describe('losing contact', () => {
  test('5 minutes without a report makes the job unknown, and it is never sent again', async () => {
    const job = await sent()
    await sweep(at('06:04'))
    expect(await status(job)).toBe('sent')
    await sweep(at('06:06'))
    expect(await status(job)).toBe('unknown')
    expect(await takeNext(at('06:07'))).toBeNull()
    expect(await checkPlot('A', at('06:07'))).toMatchObject({ kind: 'blocked', code: 'openJob' })
  })
  test('reports keep the job alive', async () => {
    const job = await sent()
    await report(job._id, { step: 'FILL', litres: 0, mlA: 0, mlB: 0, result: null }, at('06:04'))
    await sweep(at('06:06'))
    expect(await status(job)).toBe('running')
  })
  test('"it was delivered" counts the full water and the dose', async () => {
    const job = await sent()
    await sweep(at('06:06'))
    await resolve(job._id, true, at('06:10'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'done', litresDelivered: 13.3, resolvedBy: 'farmer' })
    expect(await checkPlot('A', at('06:11'))).toMatchObject({ code: 'noNeed' })
  })
  test('"it was not delivered" counts neither', async () => {
    const job = await sent()
    await sweep(at('06:06'))
    await resolve(job._id, false, at('06:10'))
    expect(await checkPlot('A', at('06:11'))).toMatchObject({ kind: 'job', litres: 13.3, doseKey: 'flowering-2' })
  })
  test('"it was not delivered" keeps the fertilizer and water the machine had already reported', async () => {
    const job = await sent()
    await report(job._id, { step: 'DELIVER', litres: 2, mlA: 43.2, mlB: 9.6, result: null }, at('06:03'))
    await sweep(at('06:10'))
    await resolve(job._id, false, at('06:11'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'fault', litresDelivered: 2, mlADelivered: 43.2 })
    expect(await checkPlot('A', at('06:12'))).toMatchObject({ kind: 'job', litres: 11.3, mlA: 0 })
  })
  test('only an unknown job can be answered', async () => {
    const job = await suggest()
    await expect(resolve(job._id, true, at('06:10'))).rejects.toMatchObject({ code: 'notUnknown' })
  })
  test("the machine's late report wins over unknown and over the farmer's answer", async () => {
    const job = await sent()
    await sweep(at('06:06'))
    await resolve(job._id, false, at('06:10'))
    await report(job._id, { ...DONE, litres: 12.9 }, at('06:20'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'done', litresDelivered: 12.9 })
  })
})

describe('reports', () => {
  test('progress moves the job to running and shows the step', async () => {
    const job = await sent()
    await report(job._id, { step: 'DELIVER', litres: 7.4, mlA: 43.2, mlB: 9.6, result: null }, at('06:03'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'running', step: 'DELIVER', litresDelivered: 7.4 })
    expect((await Device.findOne().lean()).state).toBe('DELIVER')
  })
  test('the same final report twice changes nothing', async () => {
    const job = await sent()
    await report(job._id, DONE, at('06:10'))
    const before = await Job.findById(job._id).lean()
    await report(job._id, { ...DONE, litres: 99 }, at('06:11'))
    expect(await Job.findById(job._id).lean()).toEqual(before)
  })
  test('progress arriving after the final report is ignored', async () => {
    const job = await sent()
    await report(job._id, DONE, at('06:10'))
    await report(job._id, { step: 'DELIVER', litres: 5, mlA: 0, mlB: 0, result: null }, at('06:11'))
    expect(await status(job)).toBe('done')
  })
  test('a job that was never sent cannot be reported', async () => {
    const job = await suggest()
    await expect(report(job._id, DONE, at('06:01'))).rejects.toMatchObject({ code: 'notSent' })
    expect(await status(job)).toBe('suggested')
  })
  test('a fault after dosing uses up the dose, but only counts water that arrived', async () => {
    const job = await sent()
    await report(job._id, { step: 'DELIVER', litres: 2, mlA: 43.2, mlB: 9.6, result: 'fault', fault: 'No flow' }, at('06:05'))
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'fault', fault: 'No flow' })
    expect(await Device.findOne().lean()).toMatchObject({ state: 'FAULT', fault: 'No flow' })
    await Device.updateOne({}, { state: 'IDLE', fault: null })
    expect(await checkPlot('A', at('06:10'))).toMatchObject({ kind: 'job', litres: 11.3, mlA: 0, mlB: 0 })
  })
  test('a fault before dosing does not use up the dose', async () => {
    const job = await sent()
    await report(job._id, { step: 'FILL', litres: 0, mlA: 0, mlB: 0, result: 'fault', fault: 'No water' }, at('06:05'))
    await Device.updateOne({}, { state: 'IDLE', fault: null })
    expect(await checkPlot('A', at('06:10'))).toMatchObject({ kind: 'job', mlA: 43.2 })
  })
  test('when the tank limited the job, the rest is suggested next as water only', async () => {
    await Settings.updateOne({}, { tankLitres: 10 })
    const job = await sent()
    await report(job._id, { ...DONE, litres: 10 }, at('06:10'))
    const jobs = await jobsOf('A')
    expect(jobs).toHaveLength(2)
    expect(jobs[1]).toMatchObject({ status: 'suggested', litres: 3.3, mlA: 0, doseKey: null })
  })
})

describe('fertilizer doses', () => {
  test('there is no dose the day after a dose, even when the next slot has begun', async () => {
    const job = await sent()
    await report(job._id, DONE, at('06:10'))
    const tomorrow = at('06:00', '2026-11-13')
    await addReading('A', tomorrow)
    expect(await checkPlot('A', tomorrow)).toMatchObject({ kind: 'job', litres: 13.3, mlA: 0 })
  })
  test('correcting the planting date does not allow a second dose on the same day', async () => {
    const job = await sent()
    await report(job._id, { ...DONE, litres: 5 }, at('06:10'))
    await reject((await jobsOf('A')).at(-1)._id, at('06:11'))
    await Plot.updateOne({ _id: 'A' }, { plantingDay: '2026-09-27' }) // now flowering-4
    expect(await checkPlot('A', at('06:12'))).toMatchObject({ kind: 'job', litres: 8.3, mlA: 0 })
  })
  test('a new planting starts its doses again', async () => {
    const job = await sent()
    await report(job._id, DONE, at('06:10'))
    await Plot.updateOne({ _id: 'A' }, { plantingDay: '2026-11-13' })
    const later = at('06:00', '2026-12-25') // day 42 of the new planting
    await addReading('A', later)
    expect(await checkPlot('A', later)).toMatchObject({ doseKey: 'flowering-2', mlA: 43.2 })
  })
})

test('sweep expires an old suggestion', async () => {
  const job = await suggest()
  await sweep(at('17:59'))
  expect(await status(job)).toBe('suggested')
  await sweep(at('18:00'))
  expect(await status(job)).toBe('expired')
})
