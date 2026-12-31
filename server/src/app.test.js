import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { createApp } from './app.js'
import { Device, Job, Plot, Reading, Settings } from './models.js'
import { addReading, at, freshFarm, rawFor, startDb, stopDb } from '../test/helpers.js'

beforeAll(startDb)
afterAll(stopDb)

const config = { farmerPassword: 'test-password', deviceKey: 'test-device-key', sessionSecret: 'test-session-secret' }
let time, app, farmer

beforeEach(async () => {
  await freshFarm()
  time = at('06:00')
  app = createApp({ config, now: () => time })
  farmer = request.agent(app)
  await farmer.post('/api/login').send({ password: 'test-password' }).expect(200)
})
const device = (method, path) => request(app)[method](path).set('X-Device-Key', 'test-device-key')
const readings = (over = {}) => ({
  state: 'IDLE', fault: null, plots: [{ plot: 'A', moistureRaw: rawFor(28), soilTempC: 24 }, { plot: 'B', moistureRaw: rawFor(52), soilTempC: 23.5 }], ...over,
})

describe('who may do what', () => {
  const id = '665f00000000000000000000'
  const farmerRoutes = [
    ['get', '/api/overview'], ['post', '/api/check-now'], ['get', '/api/jobs/open'],
    ['post', `/api/jobs/${id}/approve`], ['post', `/api/jobs/${id}/reject`], ['post', `/api/jobs/${id}/resolve`],
    ['get', '/api/plots/A'], ['put', '/api/plots/A'], ['get', '/api/settings'], ['put', '/api/settings'],
  ]
  const deviceRoutes = [['post', '/api/device/readings'], ['get', '/api/device/jobs/next'], ['post', `/api/device/jobs/${id}/report`]]

  test.each(farmerRoutes)('%s %s needs the farmer to be signed in', async (method, path) => {
    await request(app)[method](path).expect(401)
    await device(method, path).expect(401)
    await request(app)[method](path).set('Cookie', 'session=forged').expect(401)
  })
  test.each(deviceRoutes)('%s %s needs the device key', async (method, path) => {
    await request(app)[method](path).expect(401)
    await request(app)[method](path).set('X-Device-Key', 'wrong').expect(401)
    await farmer[method](path).expect(401)
  })
  test('a wrong password is refused, and the 11th try in a row is blocked', async () => {
    for (let i = 0; i < 10; i++) await request(app).post('/api/login').send({ password: 'nope' }).expect(401)
    const res = await request(app).post('/api/login').send({ password: 'test-password' }).expect(429)
    expect(res.body.error.message).toMatch(/15 minutes/)
  })
  test('a password that is not text is refused', async () => {
    await request(app).post('/api/login').send({ password: { $ne: null } }).expect(401)
    await request(app).post('/api/login').send().expect(401)
  })
  test('the session cookie cannot be read by scripts or sent by other sites', async () => {
    const res = await request(app).post('/api/login').send({ password: 'test-password' })
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/)
    expect(res.headers['set-cookie'][0]).toMatch(/SameSite=Strict/)
  })
  test('signing out ends the session', async () => {
    await farmer.post('/api/logout').expect(200)
    await farmer.get('/api/overview').expect(401)
  })
  test('broken JSON gives 400, not a crash', async () => {
    await farmer.post('/api/check-now').set('Content-Type', 'application/json').send('{oops').expect(400)
  })
  test('an unknown API address gives 404 as JSON', async () => {
    const res = await farmer.get('/api/nothing').expect(404)
    expect(res.body.error.code).toBe('notFound')
  })
})

describe('the machine', () => {
  test('readings are saved', async () => {
    await device('post', '/api/device/readings').send(readings()).expect(200)
    expect(await Reading.find().sort('plotId').lean()).toMatchObject([
      { plotId: 'A', moistureRaw: rawFor(28), soilTempC: 24, at: at('06:00') }, { plotId: 'B', soilTempC: 23.5 },
    ])
  })
  test.each([-127, 85, null])('a soil temperature of %s means there is no probe', async (soilTempC) => {
    await device('post', '/api/device/readings').send(readings({ plots: [{ plot: 'A', moistureRaw: 2500, soilTempC }] })).expect(200)
    expect((await Reading.findOne().lean()).soilTempC).toBeNull()
  })
  test('readings that make no sense are refused', async () => {
    await device('post', '/api/device/readings').send(readings({ plots: [{ plot: 'Z', moistureRaw: 1 }] })).expect(400)
    await device('post', '/api/device/readings').send(readings({ plots: [{ plot: 'A', moistureRaw: 'wet' }] })).expect(400)
    await device('post', '/api/device/readings').send({}).expect(400)
    expect(await Reading.countDocuments()).toBe(0)
  })
  test('a state the app does not know is refused, so a misspelt FAULT is noticed', async () => {
    await device('post', '/api/device/readings').send(readings({ state: 'ERROR' })).expect(400)
    await device('post', '/api/device/readings').send(readings({ state: 'DOSE CHECK' })).expect(200)
  })
  test('a full job goes from check to done', async () => {
    await device('post', '/api/device/readings').send(readings()).expect(200)
    await farmer.post('/api/check-now').send({ plotId: 'A' }).expect(200)
    const [job] = (await farmer.get('/api/jobs/open').expect(200)).body
    expect((await device('get', '/api/device/jobs/next').expect(200)).body).toEqual({ job: null })
    await farmer.post(`/api/jobs/${job.id}/approve`).expect(200)
    const next = (await device('get', '/api/device/jobs/next').expect(200)).body.job
    expect(next).toEqual({ id: job.id, plot: 'A', litres: 13.3, mlA: 43.2, mlB: 9.6, expiresInSeconds: 1800 })
    await device('post', `/api/device/jobs/${job.id}/report`)
      .send({ step: 'COMPLETE', litres: 13.3, mlA: 43.2, mlB: 9.6, result: 'done', fault: null }).expect(200)
    expect((await Job.findById(job.id).lean()).status).toBe('done')
  })
  test('a report with impossible numbers is refused', async () => {
    const send = (body) => device('post', '/api/device/jobs/665f00000000000000000000/report').send(body)
    await send({ step: 'FILL', litres: -1, mlA: 0, mlB: 0, result: null }).expect(400)
    await send({ step: 'FILL', litres: 1, mlA: 0, mlB: 0, result: 'maybe' }).expect(400)
    await send({ step: 'FILL', litres: 1, mlA: 0, mlB: 0, result: null }).expect(404)
  })
})

describe('jobs from the farmer', () => {
  test('approving twice gives 409 with a readable reason', async () => {
    await addReading('A', time)
    await farmer.post('/api/check-now').send({ plotId: 'A' })
    const [job] = (await farmer.get('/api/jobs/open')).body
    await farmer.post(`/api/jobs/${job.id}/approve`).expect(200)
    const res = await farmer.post(`/api/jobs/${job.id}/approve`).expect(409)
    expect(res.body.error).toMatchObject({ code: 'notSuggested', message: expect.stringMatching(/already/) })
  })
  test('a job that does not exist gives 404', async () => {
    await farmer.post('/api/jobs/665f00000000000000000000/approve').expect(404)
    await farmer.post('/api/jobs/not-an-id/approve').expect(404)
  })
  test('the delivered answer must be yes or no', async () => {
    await farmer.post('/api/jobs/665f00000000000000000000/resolve').send({ delivered: 'yes' }).expect(400)
  })
  test('check-now without a plot checks both', async () => {
    await addReading('A', time)
    await addReading('B', time)
    await farmer.post('/api/check-now').send({}).expect(200)
    expect((await farmer.get('/api/jobs/open')).body.map((j) => j.plotId).sort()).toEqual(['A', 'B'])
  })
})

describe('overview', () => {
  test('shows plots, weather, device and open jobs', async () => {
    await device('post', '/api/device/readings').send(readings())
    time = at('06:02')
    const { body } = await farmer.get('/api/overview').expect(200)
    expect(body.weather).toMatchObject({ et0: 5.2, rain: 0 })
    expect(body.device).toMatchObject({ online: true, state: 'IDLE', fault: null })
    expect(body.plots[0]).toMatchObject({
      id: 'A', crop: 'Tomato', demo: true, day: 42, stage: 'flowering', moisture: 28, soilTempC: 24, readingAgeMin: 2, threshold: 60,
    })
    expect(body.openJobs).toEqual([])
  })
  test('a plot with nothing set up or measured still appears', async () => {
    await Plot.updateOne({ _id: 'A' }, { plantingDay: null })
    const { body } = await farmer.get('/api/overview').expect(200)
    expect(body.plots[0]).toMatchObject({ id: 'A', day: null, stage: null, moisture: null, readingAgeMin: null })
    expect(body.device.online).toBe(false)
  })
  test('the device is offline after 3 minutes of silence', async () => {
    await device('get', '/api/device/jobs/next')
    time = at('06:03')
    expect((await farmer.get('/api/overview')).body.device.online).toBe(true)
    time = new Date(+at('06:03') + 1000)
    expect((await farmer.get('/api/overview')).body.device.online).toBe(false)
  })
  test('a crop stops being a demo once it has a source', async () => {
    const { crops } = await Settings.findOne().lean()
    crops.tomato.source = 'KVK leaflet'
    await farmer.put('/api/settings').send({ crops }).expect(200)
    expect((await farmer.get('/api/overview')).body.plots.map((p) => p.demo)).toEqual([false, true])
  })
})

describe('saving plots', () => {
  test('saves what is valid and returns what is missing for fertilizer', async () => {
    const res = await farmer.put('/api/plots/A').send({ areaM2: 3.5, crop: 'chilli', soilTest: null }).expect(200)
    expect(res.body).toMatchObject({ id: 'A', areaM2: 3.5, crop: 'chilli', fertilizerMissing: ['soil test'] })
    expect(await Plot.findById('A').lean()).toMatchObject({ areaM2: 3.5, plantingDay: '2026-10-01' })
  })
  test.each([
    ['areaM2', { areaM2: -2 }], ['areaM2', { areaM2: '2' }], ['plantingDay', { plantingDay: '2026-11-13' }],
    ['plantingDay', { plantingDay: '2026-02-31' }], ['soilWet', { soilDry: 2000, soilWet: 2000 }], ['soilWet', { soilWet: 3500 }],
    ['soilDry', { soilDry: 4095 }], ['soilWet', { soilWet: 20 }], ['threshold', { threshold: 0 }], ['crop', { crop: 'constructor' }], ['soilTest.p', { soilTest: { n: 1, p: -1, k: 1 } }],
  ])('%s is refused by name: %j', async (field, body) => {
    const res = await farmer.put('/api/plots/A').send(body).expect(400)
    expect(res.body.error).toMatchObject({ code: 'invalid', field, message: expect.any(String) })
  })
  test('nothing is saved when one field is wrong, and hidden fields cannot be set', async () => {
    await farmer.put('/api/plots/A').send({ areaM2: 9, threshold: 900 }).expect(400)
    await farmer.put('/api/plots/A').send({ lastCheckDay: '2030-01-01' }).expect(200)
    expect(await Plot.findById('A').lean()).toMatchObject({ areaM2: 2, lastCheckDay: null })
  })
  test('a plot that does not exist gives 404', async () => {
    await farmer.get('/api/plots/C').expect(404)
    await farmer.put('/api/plots/C').send({ areaM2: 1 }).expect(404)
  })
})

describe('saving settings', () => {
  test('saves valid settings', async () => {
    await farmer.put('/api/settings').send({ tankLitres: 50, location: { lat: 18.6, lon: 73.8 }, stageShare: [0.2, 0.5, 0.3] }).expect(200)
    expect((await farmer.get('/api/settings')).body).toMatchObject({ tankLitres: 50, stageShare: [0.2, 0.5, 0.3], efficiency: 0.9 })
  })
  test.each([
    ['stageShare', { stageShare: [0.3, 0.3, 0.3] }], ['efficiency', { efficiency: 0 }], ['location', { location: { lat: 95, lon: 0 } }],
    ['tankLitres', { tankLitres: 0 }], ['timezone', { timezone: 'Mars/Base' }], ['soilLimits.n', { soilLimits: { n: [560, 280], p: [10, 25], k: [110, 280] } }],
    ['stageDays', { stageDays: [30, 0, 60] }], ['dosesPerStage', { dosesPerStage: 2.5 }], ['stockA.n', { stockA: { n: -1 } }],
  ])('%s is refused by name', async (field, body) => {
    expect((await farmer.put('/api/settings').send(body).expect(400)).body.error).toMatchObject({ code: 'invalid', field })
  })
  test('changing crop numbers needs a source', async () => {
    const { crops } = await Settings.findOne().lean()
    crops.tomato.season.n = 150
    const res = await farmer.put('/api/settings').send({ crops }).expect(400)
    expect(res.body.error.field).toBe('crops.tomato.source')
    crops.tomato.source = 'KVK leaflet'
    await farmer.put('/api/settings').send({ crops }).expect(200)
  })
  test('a crop with missing numbers is refused', async () => {
    const { crops } = await Settings.findOne().lean()
    crops.tomato.kc = [0.6, 1.15]
    expect((await farmer.put('/api/settings').send({ crops }).expect(400)).body.error.field).toBe('crops.tomato.kc')
  })
})

test('the device document is created for a new farm', async () => {
  expect(await Device.countDocuments()).toBe(1)
})
