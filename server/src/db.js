import mongoose from 'mongoose'
import { DEFAULT_CROPS, DEFAULT_SETTINGS } from './formulas/defaults.js'
import { Device, Plot, Settings } from './models.js'

export async function connect(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  // The job rules rely on the unique indexes, so wait until they exist.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
}

// Creates whatever is missing and never changes what is already there.
export async function seed() {
  const ensure = (Model, _id, values = {}) =>
    Model.updateOne({ _id }, { $setOnInsert: values }, { upsert: true, setDefaultsOnInsert: true })
  await ensure(Plot, 'A', { crop: 'tomato' })
  await ensure(Plot, 'B', { crop: 'chilli' })
  await ensure(Settings, 'main', { ...DEFAULT_SETTINGS, crops: DEFAULT_CROPS })
  await ensure(Device, 'main')
}
