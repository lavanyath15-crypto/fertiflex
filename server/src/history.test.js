import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from './app.js'
import { Job, Plot, Reading } from './models.js'
import { at, freshFarm, rawFor, startDb, stopDb } from '../test/helpers.js'

beforeAll(startDb)
afterAll(stopDb)

const config = { farmerPassword: 'p', deviceKey: 'k', sessionSecret: 's' }
let app, farmer
beforeEach(async () => {
  await freshFarm()
  app = createApp({ config, now: () => at('12:00') })
  farmer = request.agent(app)
  await farmer.post('/api/login').send({ password: 'p' })
})
const reading = (time, day, over) => Reading.create({ plotId: 'A', at: at(time, day), moistureRaw: 2496, moisture: 28, soilTempC: 24, ...over })
const job = (over) => Job.create({
  plotId: 'A', day: '2026-11-12', status: 'done', litres: 13.3, mlA: 43.2, mlB: 9.6, suggestedAt: at('06:00'), finishedAt: at('06:20'),
  litresDelivered: 13.2, mlADelivered: 43.2, mlBDelivered: 9.6, reasons: { moisture: 28, stage: 'flowering' }, ...over,
})
const rows = async (query) => (await farmer.get(`/api/history?${query}`).expect(200)).body.rows

test('history needs the farmer to be signed in', async () => {
  await request(app).get('/api/history?type=jobs').expect(401)
  await request(app).get('/api/history.csv?type=jobs').expect(401)
})
test('readings come newest first', async () => {
  await reading('08:00', '2026-11-12')
  await reading('09:00', '2026-11-12', { moisture: 30 })
  expect((await rows('type=readings')).map((r) => r.moisture)).toEqual([30, 28])
})
test('days follow farm time, with both ends included', async () => {
  await reading('23:50', '2026-11-11')
  await reading('00:10', '2026-11-12')
  await reading('23:50', '2026-11-12')
  await reading('00:10', '2026-11-13')
  expect(await rows('type=readings&from=2026-11-12&to=2026-11-12')).toHaveLength(2)
  expect(await rows('type=readings&from=2026-11-12')).toHaveLength(3)
})
test('one plot can be picked', async () => {
  await reading('08:00', '2026-11-12')
  await reading('08:00', '2026-11-12', { plotId: 'B' })
  expect((await rows('type=readings&plot=B')).map((r) => r.plot)).toEqual(['B'])
})
test('jobs show what was asked and what arrived; faults show only faults', async () => {
  await job()
  await job({ status: 'fault', fault: 'No flow', litresDelivered: 2 })
  expect(await rows('type=jobs')).toHaveLength(2)
  expect(await rows('type=faults')).toMatchObject([{ plot: 'A', status: 'fault', fault: 'No flow', litres: 13.3, litresDelivered: 2 }])
})
test('at most 500 rows, and it says when there are more', async () => {
  await Reading.insertMany(Array.from({ length: 501 }, (_, i) => ({ plotId: 'A', at: new Date(+at('06:00') + i * 1000), moistureRaw: 2000 })))
  const { body } = await farmer.get('/api/history?type=readings').expect(200)
  expect(body.rows).toHaveLength(500)
  expect(body.more).toBe(true)
  const csv = await farmer.get('/api/history.csv?type=readings').expect(200)
  expect(csv.text.trim().split('\r\n')).toHaveLength(502)
})
test.each(['type=secrets', '', 'type=jobs&plot=Z', 'type=jobs&from=yesterday', 'type=jobs&from=2026-11-12&to=2026-11-01', 'type=jobs&plot=A&plot=B'])(
  'the filter "%s" is refused', async (query) => { await farmer.get(`/api/history?${query}`).expect(400) },
)
test('CSV opens cleanly in Excel: mark, header, farm time and quoting', async () => {
  await job({ status: 'fault', fault: 'Blocked, "maybe"' })
  const res = await farmer.get('/api/history.csv?type=jobs').expect(200)
  expect(res.headers['content-type']).toMatch(/text\/csv/)
  expect(res.headers['content-disposition']).toMatch(/fertiflex-jobs.*\.csv/)
  const [header, row] = res.text.split('\r\n')
  expect(header.charCodeAt(0)).toBe(0xfeff)
  expect(header).toContain('Suggested,Plot,Result')
  expect(row).toContain('2026-11-12 06:00,A,fault')
  expect(row).toContain('"Blocked, ""maybe"""')
})
test('text that Excel would run as a formula is made harmless', async () => {
  await job({ status: 'fault', fault: '=HYPERLINK("http://x")' })
  expect((await farmer.get('/api/history.csv?type=faults')).text).toContain(`"'=HYPERLINK(""http://x"")"`)
})
test('recalibrating a sensor does not change old readings', async () => {
  await request(app).post('/api/device/readings').set('X-Device-Key', 'k')
    .send({ state: 'IDLE', fault: null, plots: [{ plot: 'A', moistureRaw: rawFor(28), soilTempC: 24 }] }).expect(200)
  await Plot.updateOne({ _id: 'A' }, { soilDry: 3500 })
  expect((await rows('type=readings'))[0].moisture).toBe(28)
})
