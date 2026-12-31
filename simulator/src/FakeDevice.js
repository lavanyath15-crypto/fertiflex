import { setTimeout as wait } from 'node:timers/promises'

// Stands in for the ESP32. It talks to the server only through the three device
// URLs and follows the same rules the real firmware has to follow.

const FILL_L_PER_MIN = 8
const DELIVER_L_PER_MIN = 4
const DOSE_ML_PER_S = 2
const FILL_TIMEOUT_S = 180
const NO_FLOW_S = 5
const FLUSH_S = 120
const REPORT_EVERY_S = 10
const SHORTEST_WAIT_MS = 20 // timers are not accurate below this, so short waits are saved up
const PERCENT_PER_LITRE = 3
const DRYING_PERCENT_PER_HOUR = 1

const SOIL_DRY = 3000
const SOIL_WET = 1200

export const FAULTS = ['no-water', 'dose-pump', 'no-flow', 'e-stop']

class Fault extends Error {}
class PowerLost extends Error {}

const round1 = (x) => Math.round(x * 10) / 10

export class FakeDevice {
  state = 'IDLE'
  faultReason = null
  moisture = { A: 28, B: 52 }
  soilTempC = { A: 24, B: 23.5 }
  delivered = { A: 0, B: 0 } // litres that really reached each plot

  #flash = { lastJobId: null, running: null, unsent: null } // survives a power cut
  #boots = 0
  #wifi = true

  constructor({ baseUrl, key, speed = 1, fault = null, limits = { litres: 50, ml: 200 }, onStep = () => {} }) {
    Object.assign(this, { baseUrl, key, speed, fault, limits, onStep })
  }

  setWifi(on) {
    this.#wifi = on
  }

  // The power goes off and comes back at once. Memory is lost, flash is not.
  powerCut() {
    this.#boots++
    this.state = 'IDLE'
    this.faultReason = null
    const job = this.#flash.running
    if (job) this.#endWithFault(job, 'Power was lost during the job')
  }

  // A person has fixed the machine and pressed reset.
  clearFault() {
    this.fault = null
    this.faultReason = null
    this.state = 'IDLE'
  }

  async sendReadings() {
    return this.#send('POST', '/api/device/readings', {
      state: this.state,
      fault: this.faultReason,
      plots: ['A', 'B'].map((plot) => ({
        plot,
        moistureRaw: Math.round(SOIL_DRY + (this.moisture[plot] / 100) * (SOIL_WET - SOIL_DRY)),
        soilTempC: this.soilTempC[plot],
      })),
    })
  }

  // One look for work: first any unsent result, then a new job. Gives the job's
  // result, or null when there was no job.
  async pollOnce() {
    if (!(await this.#sendUnsentResult())) return null
    if (this.state === 'FAULT') return null
    const reply = await this.#send('GET', '/api/device/jobs/next')
    return reply?.job ? this.runJob(reply.job) : null
  }

  async runJob(job) {
    if (job.id === this.#flash.lastJobId || job.expiresInSeconds <= 0) return 'refused'
    this.#flash.lastJobId = job.id // saved before anything moves
    const progress = { ...job, step: 'CHECK', given: { litres: 0, mlA: 0, mlB: 0 } }
    this.#flash.running = progress
    const boot = this.#boots

    let result = 'done'
    try {
      await this.#runSteps(job, progress, boot)
      this.#finish(progress, 'done')
      this.state = 'IDLE'
    } catch (error) {
      if (error instanceof PowerLost) return 'power lost' // powerCut() already wrote the result
      if (!(error instanceof Fault)) throw error
      this.#endWithFault(progress, error.message)
      result = 'fault'
    }
    await this.#sendUnsentResult()
    return result
  }

  dry(simSeconds) {
    for (const plot of ['A', 'B']) {
      this.moisture[plot] = Math.max(0, this.moisture[plot] - (DRYING_PERCENT_PER_HOUR * simSeconds) / 3600)
    }
  }

  async #runSteps(job, progress, boot) {
    const { given } = progress
    let sinceReport = 0
    let owedMs = 0

    // Lets simulated time pass, one second at a time, and reports now and then.
    const run = async (seconds, eachSecond = () => {}) => {
      for (let left = seconds; left > 0; left -= 1) {
        const dt = Math.min(1, left)
        owedMs += (dt * 1000) / this.speed
        if (owedMs >= SHORTEST_WAIT_MS) {
          await wait(owedMs)
          owedMs = 0
        }
        if (boot !== this.#boots) throw new PowerLost()
        eachSecond(dt)
        sinceReport += dt
        if (sinceReport >= REPORT_EVERY_S) {
          sinceReport = 0
          await this.#reportProgress(progress)
        }
      }
    }
    const enter = async (step) => {
      progress.step = step
      this.state = step
      this.onStep(step)
      if (boot !== this.#boots) throw new PowerLost()
      await this.#reportProgress(progress)
    }
    const pump = async (name, ml) => {
      if (this.fault === 'dose-pump') throw new Fault(`Dosing pump ${name} did not run`)
      const field = `ml${name}`
      await run(ml / DOSE_ML_PER_S, (dt) => { given[field] = Math.min(ml, given[field] + DOSE_ML_PER_S * dt) })
      given[field] = ml
    }

    await enter('CHECK')
    if (job.litres > this.limits.litres || job.mlA > this.limits.ml || job.mlB > this.limits.ml) {
      throw new Fault("The job is above this machine's own limits")
    }
    await run(2)

    await enter('FILL') // to the job's litres, not to the top of the tank
    if (this.fault === 'no-water') {
      await run(FILL_TIMEOUT_S)
      throw new Fault('The tank did not fill in time. The storage tank may be empty')
    }
    await run((job.litres / FILL_L_PER_MIN) * 60)

    const fertilizer = job.mlA > 0 || job.mlB > 0
    if (fertilizer) {
      await enter('DOSE')
      await pump('A', job.mlA)
      await run(30) // stir between the stocks, so they never meet undiluted
      await pump('B', job.mlB)
      await enter('STIR')
      await run(60)
      await enter('DOSE CHECK')
      await run(2)
    }

    await enter('DELIVER')
    if (this.fault === 'e-stop') throw new Fault('The emergency stop was pressed')
    if (this.fault === 'no-flow') {
      await run(NO_FLOW_S)
      throw new Fault('No flow to the plot. A pipe may be blocked')
    }
    await run((job.litres / DELIVER_L_PER_MIN) * 60, (dt) => {
      const litres = Math.min(job.litres - given.litres, (DELIVER_L_PER_MIN * dt) / 60)
      given.litres += litres
      this.delivered[job.plot] += litres
      this.moisture[job.plot] = Math.min(95, this.moisture[job.plot] + litres * PERCENT_PER_LITRE)
    })
    await enter('METER')

    if (fertilizer) {
      await enter('FLUSH')
      await run(FLUSH_S)
    }
    await enter('COMPLETE')
  }

  #body({ step, given }, result = null, fault = null) {
    return { step, litres: round1(given.litres), mlA: round1(given.mlA), mlB: round1(given.mlB), result, fault }
  }

  // Progress may be lost when Wi-Fi is off. Only the final result must arrive.
  #reportProgress(progress) {
    return this.#send('POST', `/api/device/jobs/${progress.id}/report`, this.#body(progress))
  }

  #finish(progress, result, fault = null) {
    this.#flash.running = null
    this.#flash.unsent = { id: progress.id, body: this.#body(progress, result, fault) }
  }

  #endWithFault(progress, reason) {
    this.#finish(progress, 'fault', reason)
    this.state = 'FAULT'
    this.faultReason = reason
  }

  // Keeps the final result until the server has confirmed it.
  async #sendUnsentResult() {
    const { unsent } = this.#flash
    if (!unsent) return true
    const reply = await this.#send('POST', `/api/device/jobs/${unsent.id}/report`, unsent.body)
    if (!reply) return false
    this.#flash.unsent = null
    return true
  }

  // The reply, or null when the server was not reached. A refusal (4xx) is a
  // final answer, so it is returned rather than tried again.
  async #send(method, path, body) {
    if (!this.#wifi) return null
    try {
      const response = await fetch(this.baseUrl + path, {
        method,
        headers: { 'X-Device-Key': this.key, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      })
      if (response.status >= 500) return null
      const reply = await response.json()
      if (!response.ok) console.warn(`The server refused ${method} ${path}: ${reply.error?.message}`)
      return reply
    } catch {
      return null
    }
  }
}
