import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { createApp } from './app.js'
import { connect, seed } from './db.js'
import { tick } from './scheduler.js'

const root = join(import.meta.dirname, '..', '..')

function readConfig() {
  try {
    process.loadEnvFile(join(root, '.env'))
  } catch {
    // The settings may also come from the environment. Checked below.
  }
  const names = ['MONGO_URL', 'FARMER_PASSWORD', 'DEVICE_KEY', 'SESSION_SECRET', 'PORT']
  const missing = names.filter((name) => !process.env[name])
  if (missing.length) {
    console.error(`Missing settings: ${missing.join(', ')}. Run "npm run setup" first.`)
    process.exit(1)
  }
  return process.env
}

const env = readConfig()
try {
  await connect(env.MONGO_URL)
} catch (error) {
  console.error(`Could not reach the database. Is the MongoDB service running? (${error.message})`)
  process.exit(1)
}
await seed()

const app = createApp({
  config: { farmerPassword: env.FARMER_PASSWORD, deviceKey: env.DEVICE_KEY, sessionSecret: env.SESSION_SECRET },
  webDir: join(root, 'web', 'dist'),
})
app.listen(Number(env.PORT), '0.0.0.0', (error) => {
  if (error) {
    console.error(`Could not start on port ${env.PORT}: ${error.message}`)
    process.exit(1)
  }
  const addresses = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address)
  console.log(`Fertiflex is running.\n  On this laptop: http://localhost:${env.PORT}`)
  for (const address of addresses) console.log(`  On the same Wi-Fi: http://${address}:${env.PORT}`)
})

let busy = false
async function minute() {
  if (busy) return
  busy = true
  try {
    await tick(new Date())
  } catch (error) {
    console.error('The minute check failed and will run again:', error)
  } finally {
    busy = false
  }
}
setInterval(minute, 60_000)
minute()
