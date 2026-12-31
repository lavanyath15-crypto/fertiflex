import { useState } from 'react'
import { send } from '../api.js'
import { clock, stepName, whyNoJob } from '../format.js'
import { DemoTag } from './Home.jsx'

const round = (x, digits = 1) => x.toFixed(digits)

export function Jobs({ overview, refresh }) {
  const { plots, openJobs } = overview
  const [busy, setBusy] = useState(null)
  const [refusal, setRefusal] = useState('')

  // Buttons stay off until the new state has been loaded, so a second tap does nothing.
  async function act(job, action, body = {}) {
    setBusy(job.id)
    setRefusal('')
    try {
      await send('POST', `/api/jobs/${job.id}/${action}`, body)
    } catch (problem) {
      setRefusal(`Plot ${job.plotId}: ${problem.message}`)
    }
    await refresh()
    setBusy(null)
  }

  const idle = plots.filter((p) => !openJobs.some((j) => j.plotId === p.id))
  return (
    <>
      <h1>Jobs</h1>
      {refusal && <p role="alert" className="notice warn">{refusal}</p>}
      {openJobs.map((job) => {
        const plot = plots.find((p) => p.id === job.plotId)
        return <JobCard key={job.id} job={job} plot={plot} busy={busy === job.id} act={(...args) => act(job, ...args)} />
      })}
      {idle.map((plot) => (
        <section key={plot.id} className="card">
          <h2>Plot {plot.id}: no job</h2>
          <p>{whyNoJob(plot)}</p>
        </section>
      ))}
    </>
  )
}

function JobCard({ job, plot, busy, act }) {
  return (
    <section className="card">
      <div className="title-row">
        <h2>Plot {job.plotId}: {plot?.crop}</h2>
        {plot?.demo && <DemoTag />}
      </div>
      <Amounts job={job} />
      {job.status === 'suggested' && (
        <>
          <Reasons job={job} />
          <p className="muted">Expires at {clock(job.expiresAt)}</p>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => act('approve')}>Approve</button>
            <button disabled={busy} onClick={() => act('reject')}>Reject</button>
          </div>
        </>
      )}
      {job.status === 'approved' && (
        <>
          <p>Approved. Waiting for the machine to collect it, until {clock(job.expiresAt)}.</p>
          <div className="actions"><button disabled={busy} onClick={() => act('reject')}>Cancel</button></div>
        </>
      )}
      {['sent', 'running'].includes(job.status) && <Progress job={job} />}
      {job.status === 'unknown' && (
        <div className="notice warn">
          <p>Contact with the machine was lost during this job. Please check the plot and the machine first.</p>
          {(job.mlADelivered > 0 || job.mlBDelivered > 0) && <p>The tank may still hold fertilizer. Empty it before the next job, and not onto the soil.</p>}
          <p><strong>Was it delivered?</strong></p>
          <div className="actions">
            <button disabled={busy} onClick={() => act('resolve', { delivered: true })}>Yes, it was</button>
            <button disabled={busy} onClick={() => act('resolve', { delivered: false })}>No, it was not</button>
          </div>
        </div>
      )}
    </section>
  )
}

function Amounts({ job }) {
  return (
    <dl className="amounts">
      <div className="water"><dt>Water</dt><dd>{job.litres} L</dd></div>
      {job.mlA > 0 && <div><dt>Stock A</dt><dd>{job.mlA} ml</dd></div>}
      {job.mlB > 0 && <div><dt>Stock B</dt><dd>{job.mlB} ml</dd></div>}
    </dl>
  )
}

function Reasons({ job }) {
  const { et0, kc, etc, rain, moisture, threshold, litresNeeded, fertilizerNote, shortfall, replaces } = job.reasons
  const later = litresNeeded - job.litres
  return (
    <div className="reasons">
      <h3>Why</h3>
      <ul>
        {replaces && <li>This job replaces an earlier one, because conditions changed.</li>}
        <li>Soil moisture is {moisture}%, and the limit is {threshold}%.</li>
        <li>The crop uses {et0} × {kc} = {round(etc)} mm today, with {rain} mm of rain expected.</li>
        {later > 0.05 && <li>The tank is too small for all of it. The other {round(later)} L will come as another job.</li>}
        {fertilizerNote && <li>{fertilizerNote}</li>}
        {shortfall.p >= 0.01 && <li>Stock B leaves the crop {round(shortfall.p, 2)} g short of P₂O₅.</li>}
        {shortfall.k >= 0.01 && <li>Stock B leaves the crop {round(shortfall.k, 2)} g short of K₂O.</li>}
      </ul>
    </div>
  )
}

function Progress({ job }) {
  const steps = job.mlA > 0 || job.mlB > 0
    ? ['CHECK', 'FILL', 'DOSE', 'STIR', 'DOSE CHECK', 'DELIVER', 'METER', 'FLUSH']
    : ['CHECK', 'FILL', 'DELIVER', 'METER']
  const current = steps.indexOf(job.step)
  return (
    <>
      <ol className="steps">
        {steps.map((step, i) => (
          <li key={step} className={i < current ? 'past' : ''} aria-current={i === current ? 'step' : undefined}>
            <span>{stepName(step)}</span>{i < current && <span aria-label="finished"> ✓</span>}
          </li>
        ))}
      </ol>
      <p>{job.litresDelivered} of {job.litres} L delivered</p>
      <div className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (job.litresDelivered / job.litres) * 100)}%` }} /></div>
    </>
  )
}
