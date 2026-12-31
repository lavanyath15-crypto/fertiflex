import { Router } from 'express'
import { Job, Reading, Settings } from '../models.js'
import { farmTime, localClock, localDay } from '../time.js'
import { checkHistoryQuery } from '../validate.js'

const PAGE = 500
const nextDay = (day) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)

const jobRow = (j) => ({
  suggestedAt: j.suggestedAt, finishedAt: j.finishedAt ?? null, plot: j.plotId, status: j.status,
  stage: j.reasons?.stage ?? null, moisture: j.reasons?.moisture ?? null,
  litres: j.litres, litresDelivered: j.litresDelivered, mlA: j.mlA, mlADelivered: j.mlADelivered,
  mlB: j.mlB, mlBDelivered: j.mlBDelivered, fault: j.fault ?? null,
})
const readingRow = (r) => ({
  at: r.at, plot: r.plotId, moisture: r.moisture ?? null, moistureRaw: r.moistureRaw ?? null, soilTempC: r.soilTempC ?? null,
})

const JOB_COLUMNS = {
  Suggested: 'suggestedAt', Plot: 'plot', Result: 'status', Finished: 'finishedAt', Stage: 'stage', 'Moisture %': 'moisture',
  'Water asked L': 'litres', 'Water delivered L': 'litresDelivered', 'Stock A asked ml': 'mlA', 'Stock A dosed ml': 'mlADelivered',
  'Stock B asked ml': 'mlB', 'Stock B dosed ml': 'mlBDelivered', Fault: 'fault',
}
const KINDS = {
  readings: {
    Model: Reading, time: 'at', where: {}, row: readingRow,
    columns: { Time: 'at', Plot: 'plot', 'Moisture %': 'moisture', 'Sensor number': 'moistureRaw', 'Soil temperature C': 'soilTempC' },
  },
  jobs: { Model: Job, time: 'suggestedAt', where: {}, row: jobRow, columns: JOB_COLUMNS },
  faults: { Model: Job, time: 'suggestedAt', where: { status: 'fault' }, row: jobRow, columns: JOB_COLUMNS },
}

function find({ type, plot, from, to }, timezone) {
  const { Model, time, where } = KINDS[type]
  const range = {
    ...(from && { $gte: farmTime(from, '00:00', timezone) }),
    ...(to && { $lt: farmTime(nextDay(to), '00:00', timezone) }),
  }
  return Model.find({ ...where, ...(plot && { plotId: plot }), ...((from || to) && { [time]: range }) }).sort({ [time]: -1, _id: -1 }).lean()
}

function csvCell(value, timezone) {
  if (value == null) return ''
  if (value instanceof Date) return `${localDay(value, timezone)} ${localClock(value, timezone)}`
  if (typeof value === 'number') return String(value)
  // Excel runs text that starts with these as a formula. The ' stops that.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function historyRoutes(now) {
  const router = Router()
  const timezoneOf = async () => (await Settings.findById('main').lean()).timezone

  router.get('/history', async (req, res) => {
    const query = checkHistoryQuery(req.query)
    const found = await find(query, await timezoneOf()).limit(PAGE + 1)
    res.json({ rows: found.slice(0, PAGE).map(KINDS[query.type].row), more: found.length > PAGE })
  })

  router.get('/history.csv', async (req, res) => {
    const query = checkHistoryQuery(req.query)
    const timezone = await timezoneOf()
    const { row, columns } = KINDS[query.type]
    const lines = (await find(query, timezone)).map(row)
      .map((r) => Object.values(columns).map((key) => csvCell(r[key], timezone)).join(','))
    res.type('text/csv').attachment(`fertiflex-${query.type}-${localDay(now(), timezone)}.csv`)
    res.send(`\uFEFF${[Object.keys(columns).join(','), ...lines].join('\r\n')}\r\n`)
  })

  return router
}
