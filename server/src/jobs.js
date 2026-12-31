import { checkPlot, recheck } from './checks.js'
import mongoose from 'mongoose'
import { Device, Job, Plot } from './models.js'

// Every change of a job's status happens here. Each one is a single database
// update that names the status it expects, so two requests cannot both win.

const PICKUP_MS = 30 * 60_000
const SILENCE_MS = 5 * 60_000
const CLOSED = { openPlot: 1, active: 1 }

export class JobError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const change = (id, from, set, unset) =>
  Job.findOneAndUpdate({ _id: id, status: { $in: from } }, { $set: set, ...(unset && { $unset: unset }) }, { returnDocument: 'after' }).lean()

async function find(id) {
  const job = mongoose.isValidObjectId(id) ? await Job.findById(id).lean() : null
  if (!job) throw new JobError('notFound', 'This job does not exist.')
  return job
}

// Compares a job that has not been collected yet with what the plot needs now.
// If it is no longer right it is withdrawn, and replaced by a new suggestion if
// the plot still needs something.
export async function reconcile(job, now) {
  const decision = await recheck(job, now)
  if (decision.kind === 'blocked') return decision

  if (decision.kind === 'notNeeded') {
    if (await withdraw(job, now)) {
      const { kind, code, message } = decision
      await Plot.updateOne({ _id: job.plotId }, { lastDecision: { kind, code, message, at: now } })
    }
    return decision
  }
  const lower = ['litres', 'mlA', 'mlB'].some((x) => decision[x] < job[x] * 0.9)
  if (!lower) return { kind: 'ok' }
  if (await withdraw(job, now)) await checkPlot(job.plotId, now, { replaces: true })
  return { kind: 'changed', code: 'changed', message: 'Conditions changed, so this job was replaced. Check the new numbers.' }
}

const withdraw = (job, now) => change(job._id, ['suggested', 'approved'], { status: 'withdrawn', finishedAt: now }, CLOSED)

export async function approve(id, now) {
  const job = await find(id)
  if (job.status !== 'suggested') throw new JobError('notSuggested', `This job is already ${job.status}.`)
  if (job.expiresAt <= now) throw new JobError('expired', 'This suggestion has expired. Tap "Check now" for a new one.')

  const result = await reconcile(job, now)
  if (result.kind !== 'ok') throw new JobError(result.code, result.message)

  const approved = await change(id, ['suggested'], { status: 'approved', approvedAt: now, expiresAt: new Date(+now + PICKUP_MS) })
  if (!approved) throw new JobError('notSuggested', 'This job was already answered.')
  return approved
}

export async function reject(id, now) {
  await find(id)
  const rejected = await change(id, ['suggested', 'approved'], { status: 'rejected', finishedAt: now }, CLOSED)
  if (!rejected) throw new JobError('tooLate', 'This job can no longer be rejected.')
  // The farmer said no for today, so the morning check must not ask again.
  await Plot.updateOne({ _id: rejected.plotId }, { lastCheckDay: rejected.day })
  return rejected
}

// The farmer's answer to "Was it delivered?" after contact was lost. After "no",
// amounts the machine had already reported stay, because they are in the tank or soil.
export async function resolve(id, delivered, now) {
  const job = await find(id)
  const outcome = delivered
    ? { status: 'done', litresDelivered: job.litres, mlADelivered: job.mlA, mlBDelivered: job.mlB }
    : { status: 'fault', fault: 'Not delivered, according to the farmer' }
  const resolved = await change(id, ['unknown'], { ...outcome, resolvedBy: 'farmer', finishedAt: now }, CLOSED)
  if (!resolved) throw new JobError('notUnknown', 'This job already has a result.')
  return resolved
}

// The next approved job for the machine. A job is only ever handed out once, and
// only if it is still right: a late report, a new reading or a changed setting may
// have made it wrong since the farmer approved it.
export async function takeNext(now) {
  const device = await Device.findById('main').lean()
  if (device.state === 'FAULT' || await Job.exists({ active: true })) return null
  const approved = await Job.find({ status: 'approved', expiresAt: { $gt: now } }).sort({ approvedAt: 1 }).lean()
  for (const job of approved) {
    if ((await reconcile(job, now)).kind !== 'ok') continue
    const next = await handOut(job._id, now)
    if (next) return next
  }
  return null
}

async function handOut(id, now) {
  try {
    const job = await change(id, ['approved'], { status: 'sent', sentAt: now, lastReportAt: now, active: true })
    if (!job) return null
    return {
      id: String(job._id), plot: job.plotId, litres: job.litres, mlA: job.mlA, mlB: job.mlB,
      expiresInSeconds: Math.floor((job.expiresAt - now) / 1000),
    }
  } catch (error) {
    if (error.code === 11000) return null // another job is still active
    throw error
  }
}

export async function report(id, { step, litres, mlA, mlB, result, fault }, now) {
  const job = await find(id)
  if (!job.sentAt) throw new JobError('notSent', 'This job was never sent to the machine.')

  if (!result) {
    const running = await Job.findOneAndUpdate(
      { _id: id, status: { $in: ['sent', 'running', 'unknown'] } },
      {
        $set: { status: 'running', step, lastReportAt: now, active: true },
        $max: { litresDelivered: litres, mlADelivered: mlA, mlBDelivered: mlB },
      },
      { returnDocument: 'after' },
    ).lean()
    if (running) await Device.updateOne({ _id: 'main' }, { state: step, fault: null })
    return running ?? job
  }

  const finished = await Job.findOneAndUpdate(
    // The machine knows best, so it may also correct the farmer's answer.
    { _id: id, $or: [{ status: { $in: ['sent', 'running', 'unknown'] } }, { resolvedBy: 'farmer' }] },
    {
      $set: {
        status: result, step, fault: result === 'fault' ? fault : null, lastReportAt: now, finishedAt: now,
        litresDelivered: litres, mlADelivered: mlA, mlBDelivered: mlB, resolvedBy: 'device',
      },
      $unset: CLOSED,
    },
    { returnDocument: 'after' },
  ).lean()
  if (!finished) return job // a repeat of a report that was already saved

  await Device.updateOne({ _id: 'main' }, result === 'fault' ? { state: 'FAULT', fault } : { state: 'IDLE', fault: null })
  if (result === 'done') await checkPlot(job.plotId, now)
  return finished
}

// Closes what has timed out. Runs every minute.
export async function sweep(now) {
  await Job.updateMany(
    { status: { $in: ['suggested', 'approved'] }, expiresAt: { $lte: now } },
    { $set: { status: 'expired', finishedAt: now }, $unset: CLOSED },
  )
  await Job.updateMany(
    { status: { $in: ['sent', 'running'] }, lastReportAt: { $lt: new Date(now - SILENCE_MS) } },
    { $set: { status: 'unknown' }, $unset: { active: 1 } },
  )
}
