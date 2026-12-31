import mongoose from 'mongoose'

const { Schema } = mongoose
const options = { versionKey: false, minimize: false }
const Mixed = Schema.Types.Mixed

const plot = new Schema({
  _id: String, // 'A' or 'B'
  crop: String,
  areaM2: { type: Number, default: null },
  plantingDay: { type: String, default: null },
  soilTest: { type: Mixed, default: null }, // { n, p, k } in kg/ha
  threshold: { type: Number, default: 60 },
  soilDry: { type: Number, default: 3000 },
  soilWet: { type: Number, default: 1200 },
  lastCheckDay: { type: String, default: null }, // last day the morning check finished
  lastDecision: { type: Mixed, default: null }, // { kind, code, message, at }
}, options)

// One document. Its shape is DEFAULT_SETTINGS plus `crops`.
const settings = new Schema({ _id: String }, { ...options, strict: false })

const reading = new Schema({
  plotId: String,
  at: Date,
  moistureRaw: Number,
  moisture: Number, // % with the calibration of that moment
  soilTempC: Number,
}, options)
reading.index({ plotId: 1, at: -1 })
reading.index({ at: -1 })

// One document.
const device = new Schema({
  _id: String,
  state: { type: String, default: 'IDLE' },
  fault: { type: String, default: null },
  lastSeenAt: { type: Date, default: null },
}, options)

const job = new Schema({
  plotId: String,
  day: String, // farm day the job counts towards
  status: {
    type: String,
    enum: ['suggested', 'approved', 'sent', 'running', 'done', 'rejected', 'expired', 'withdrawn', 'fault', 'unknown'],
  },
  litres: Number,
  mlA: { type: Number, default: 0 },
  mlB: { type: Number, default: 0 },
  doseKey: { type: String, default: null },
  reasons: Mixed,
  suggestedAt: Date,
  expiresAt: Date,
  approvedAt: Date,
  sentAt: Date,
  lastReportAt: Date,
  step: String,
  litresDelivered: { type: Number, default: 0 },
  mlADelivered: { type: Number, default: 0 },
  mlBDelivered: { type: Number, default: 0 },
  fault: String,
  finishedAt: Date,
  resolvedBy: String, // 'farmer' when the outcome came from the farmer
  // These two exist only while they apply, so the unique indexes below let the
  // database itself guarantee one open job per plot and one active job in all.
  openPlot: String,
  active: Boolean,
}, options)
job.index({ openPlot: 1 }, { unique: true, sparse: true })
job.index({ active: 1 }, { unique: true, sparse: true })
job.index({ plotId: 1, suggestedAt: -1 })

export const Plot = mongoose.model('Plot', plot)
export const Settings = mongoose.model('Settings', settings)
export const Reading = mongoose.model('Reading', reading)
export const Device = mongoose.model('Device', device)
export const Job = mongoose.model('Job', job)
