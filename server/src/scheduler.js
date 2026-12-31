import { checkPlot } from './checks.js'
import { reconcile, sweep } from './jobs.js'
import { Job, Plot, Settings } from './models.js'
import { localDay, minuteOfDay } from './time.js'

const CHECK_FROM = 6 * 60
const CHECK_UNTIL = 18 * 60

// Runs every minute.
export async function tick(now) {
  await sweep(now)
  for (const job of await Job.find({ status: { $in: ['suggested', 'approved'] } }).lean()) await reconcile(job, now)

  // The first check of the day also runs late, for example when the laptop was
  // asleep at 6:00. A blocked check is tried again on the next tick.
  const { timezone } = await Settings.findById('main').lean()
  const minute = minuteOfDay(now, timezone)
  if (minute < CHECK_FROM || minute >= CHECK_UNTIL) return
  const today = localDay(now, timezone)
  for (const { _id } of await Plot.find({ lastCheckDay: { $ne: today } }).sort('_id').lean()) {
    const { kind } = await checkPlot(_id, now)
    if (kind !== 'blocked') await Plot.updateOne({ _id }, { lastCheckDay: today })
  }
}
