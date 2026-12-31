import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { createApp } from '../../server/src/app.js'
import { checkPlot } from '../../server/src/checks.js'
import { approve, sweep } from '../../server/src/jobs.js'
import { Device, Job, Reading, Settings } from '../../server/src/models.js'
import { at, freshFarm, jobsOf, startDb, stopDb } from '../../server/test/helpers.js'
import { FakeDevice } from '../src/FakeDevice.js'

beforeAll(startDb)
afterAll(stopDb)

const FULL = ['CHECK', 'FILL', 'DOSE', 'STIR', 'DOSE CHECK', 'DELIVER', 'METER', 'FLUSH', 'COMPLETE']
let time, server, baseUrl

beforeEach(async () => {
  await freshFarm()
  time = at('06:00')
  const app = createApp({ config: { farmerPassword: 'p', deviceKey: 'test-device-key', sessionSecret: 's' }, now: () => time })
  await new Promise((done) => { server = app.listen(0, '127.0.0.1', done) })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})
afterEach(() => new Promise((done) => { server.closeAllConnections(); server.close(done) }))

const makeDevice = (options = {}) => new FakeDevice({ baseUrl, key: 'test-device-key', speed: 100_000, ...options })

async function approvedJob(device) {
  await device.sendReadings()
  await checkPlot('A', time)
  const job = (await jobsOf('A')).at(-1)
  await approve(job._id, time)
  return job
}
const saved = (job) => Job.findById(job._id).lean()

test('sends readings the server can use', async () => {
  const device = makeDevice()
  await device.sendReadings()
  expect(await Reading.countDocuments()).toBe(2)
  expect((await checkPlot('A', time)).reasons.moisture).toBe(28)
})

test('a fertilizer job runs every step and delivers what was asked', async () => {
  const steps = []
  const device = makeDevice({ onStep: (step) => steps.push(step) })
  const job = await approvedJob(device)
  await device.pollOnce()
  expect(steps).toEqual(FULL)
  expect(await saved(job)).toMatchObject({ status: 'done', step: 'COMPLETE', litresDelivered: 13.3, mlADelivered: 43.2, mlBDelivered: 9.6 })
  expect(device.moisture.A).toBeGreaterThan(28)
  expect((await Device.findOne().lean()).state).toBe('IDLE')
})

test('a water-only job skips the fertilizer steps', async () => {
  await Settings.updateOne({}, { stockA: { n: null } })
  const steps = []
  const device = makeDevice({ onStep: (step) => steps.push(step) })
  const job = await approvedJob(device)
  await device.pollOnce()
  expect(steps).toEqual(['CHECK', 'FILL', 'DELIVER', 'METER', 'COMPLETE'])
  expect(await saved(job)).toMatchObject({ status: 'done', litresDelivered: 13.3, mlADelivered: 0 })
})

test('with no approved job it does nothing', async () => {
  const steps = []
  const device = makeDevice({ onStep: (step) => steps.push(step) })
  expect(await device.pollOnce()).toBeNull()
  expect(steps).toEqual([])
})

describe('faults', () => {
  test.each([
    ['no-water', 'FILL', /fill/i, 0],
    ['dose-pump', 'DOSE', /pump/i, 0],
    ['no-flow', 'DELIVER', /flow/i, 43.2],
    ['e-stop', 'DELIVER', /stop/i, 43.2],
  ])('%s stops the job and waits for a person', async (fault, step, reason, mlA) => {
    const device = makeDevice({ fault })
    const job = await approvedJob(device)
    await device.pollOnce()
    expect(await saved(job)).toMatchObject({ status: 'fault', step, fault: expect.stringMatching(reason), mlADelivered: mlA })
    expect((await Device.findOne().lean()).state).toBe('FAULT')

    await device.sendReadings()
    expect((await checkPlot('A', time)).code).toBe('deviceFault')
    device.clearFault()
    await device.sendReadings()
    expect((await checkPlot('A', time)).kind).toBe('job')
  })
})

describe('trouble in the middle of a job', () => {
  test('Wi-Fi lost during delivery: the job is unknown, then done, and ran once', async () => {
    const device = makeDevice({ onStep: (step) => { if (step === 'DELIVER') device.setWifi(false) } })
    const job = await approvedJob(device)
    await device.pollOnce()
    time = at('06:20')
    await sweep(time)
    expect((await saved(job)).status).toBe('unknown')

    await device.pollOnce() // still offline
    expect((await saved(job)).status).toBe('unknown')
    device.setWifi(true)
    await device.pollOnce()
    expect(await saved(job)).toMatchObject({ status: 'done', litresDelivered: 13.3 })
    expect(device.delivered.A).toBeCloseTo(13.3, 1)
  })

  test('a power cut ends the job as a fault and it does not resume', async () => {
    const steps = []
    const device = makeDevice({ onStep: (step) => { steps.push(step); if (step === 'DELIVER') device.powerCut() } })
    const job = await approvedJob(device)
    await device.pollOnce()
    await device.pollOnce()
    expect(await saved(job)).toMatchObject({ status: 'fault', fault: 'Power was lost during the job', mlADelivered: 43.2 })
    expect(steps.at(-1)).toBe('DELIVER')
    expect(device.state).toBe('FAULT')
    expect(device.delivered.A).toBe(0)
  })
})

describe('what the machine refuses by itself', () => {
  const job = { id: 'job-1', plot: 'A', litres: 5, mlA: 0, mlB: 0, expiresInSeconds: 60 }

  test('the same job a second time, even after a restart', async () => {
    const device = makeDevice()
    expect(await device.runJob(job)).toBe('done')
    expect(await device.runJob(job)).toBe('refused')
    device.powerCut()
    expect(await device.runJob(job)).toBe('refused')
    expect(device.delivered.A).toBeCloseTo(5, 1)
  })
  test('an expired job', async () => {
    const device = makeDevice()
    expect(await device.runJob({ ...job, expiresInSeconds: 0 })).toBe('refused')
    expect(device.delivered.A).toBe(0)
  })
  test('a job above its own limits becomes a fault', async () => {
    const device = makeDevice({ limits: { litres: 10, ml: 100 } })
    const big = await approvedJob(device) // 13.3 L
    await device.pollOnce()
    expect(await saved(big)).toMatchObject({ status: 'fault', fault: expect.stringMatching(/limit/i), litresDelivered: 0 })
    expect(device.delivered.A).toBe(0)
  })
})
