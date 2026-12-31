// Runs the simulated ESP32: npm run device -- --speed 20 --fault no-flow
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { FakeDevice, FAULTS } from './FakeDevice.js'

const { values } = parseArgs({
  options: {
    speed: { type: 'string', default: '20' },
    fault: { type: 'string' },
    url: { type: 'string' },
    poll: { type: 'string', default: '5' },
  },
})
const stop = (message) => { console.error(message); process.exit(1) }

try {
  process.loadEnvFile(join(import.meta.dirname, '..', '..', '.env'))
} catch {
  // The key may also come from the environment. Checked below.
}
const speed = Number(values.speed)
const pollSeconds = Number(values.poll)
if (!process.env.DEVICE_KEY) stop('DEVICE_KEY is missing. Run "npm run setup" first.')
if (!(speed > 0)) stop('--speed must be a number above 0.')
if (!(pollSeconds > 0)) stop('--poll must be a number of seconds above 0.')
if (values.fault && !FAULTS.includes(values.fault)) stop(`--fault must be one of: ${FAULTS.join(', ')}`)

const log = (text) => console.log(`${new Date().toLocaleTimeString()}  ${text}`)
const device = new FakeDevice({
  baseUrl: values.url ?? `http://127.0.0.1:${process.env.PORT ?? 4000}`,
  key: process.env.DEVICE_KEY,
  speed,
  fault: values.fault ?? null,
  onStep: (step) => log(step),
})

const HELP = `Commands:
  clear            fix the machine and clear a fault
  wifi off | on    lose or regain Wi-Fi
  power            cut the power for a moment
  fault <name>     cause a fault in the next job: ${FAULTS.join(', ')}
  soil A 30        set the soil moisture of a plot, in %
  temp A 12        set the soil temperature of a plot, in °C`

const showState = async () => {
  await device.sendReadings()
  log(`State ${device.state}${device.faultReason ? ` (${device.faultReason})` : ''}, soil A ${device.moisture.A.toFixed(0)}%, B ${device.moisture.B.toFixed(0)}%`)
}

const commands = {
  clear: () => device.clearFault(),
  wifi: (value) => device.setWifi(value !== 'off'),
  power: () => device.powerCut(),
  fault: (name) => (FAULTS.includes(name) ? void (device.fault = name) : console.log(HELP)),
  soil: (plot, percent) => setPlot(device.moisture, plot, percent),
  temp: (plot, celsius) => setPlot(device.soilTempC, plot, celsius),
}
function setPlot(target, plot, value) {
  const key = plot?.toUpperCase()
  if (!(key in target) || value === undefined || !Number.isFinite(Number(value))) return console.log(HELP)
  target[key] = Number(value)
}
createInterface({ input: process.stdin }).on('line', async (line) => {
  const [name, ...args] = line.trim().split(/\s+/)
  if (!Object.hasOwn(commands, name)) return console.log(HELP)
  commands[name](...args)
  await showState()
})

log(`SIMULATED ESP32, not real hardware. Speed ${speed}x.`)
console.log(HELP)
await showState()

let sinceReadings = 0
for (;;) {
  await wait(pollSeconds * 1000)
  const result = await device.pollOnce()
  device.dry(pollSeconds * speed)
  sinceReadings += pollSeconds
  if (result || sinceReadings >= 60) {
    sinceReadings = 0
    await showState()
  }
}
