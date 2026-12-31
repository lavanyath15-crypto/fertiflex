import { useState } from 'react'
import { send } from '../api.js'
import { ago, clock, stepName, whyNoJob } from '../format.js'

const MAX_READING_AGE_MIN = 30

export function Home({ overview, refresh }) {
  const { weather, device, plots, openJobs } = overview
  return (
    <>
      <div className="title-row">
        <h1>Home</h1>
        <CheckNow refresh={refresh} />
      </div>
      <Machine device={device} />
      <p className="weather card">
        {weather
          ? <>Today: up to {weather.tempMax ?? '–'} °C, {weather.rain} mm rain expected, ET₀ {weather.et0} mm</>
          : "Today's weather is not available."}
      </p>
      <div className="plots">
        {plots.map((plot) => <PlotCard key={plot.id} plot={plot} job={openJobs.find((j) => j.plotId === plot.id)} />)}
      </div>
    </>
  )
}

function CheckNow({ refresh }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function check() {
    setBusy(true)
    setError('')
    try {
      await send('POST', '/api/check-now', {})
      await refresh()
    } catch (problem) {
      setError(problem.message)
    }
    setBusy(false)
  }
  return (
    <div className="check-now">
      <button onClick={check} disabled={busy}>Check now</button>
      {error && <p role="alert" className="notice bad">{error}</p>}
    </div>
  )
}

function Machine({ device }) {
  const { online, state, fault, lastSeenAt } = device
  let tone = 'good'
  let text = 'Machine online, idle'
  if (state === 'FAULT') {
    tone = 'bad'
    text = `Fault: ${fault ?? 'unknown reason'}. Clear it at the machine.`
  } else if (!online) {
    tone = 'warn'
    text = lastSeenAt ? `Machine offline, last seen at ${clock(lastSeenAt)}` : 'Machine offline, never connected'
  } else if (state !== 'IDLE') {
    text = `Machine running: ${stepName(state)}`
  }
  return <p role="status" aria-label="Machine" className={`notice ${tone}`}>{text}</p>
}

export const DemoTag = () => <span className="tag" title="These crop numbers are for demonstration, not farming advice">Demo values</span>

function PlotCard({ plot, job }) {
  const { id, crop, demo, day, stage, moisture, threshold, soilTempC, readingAgeMin } = plot
  const old = readingAgeMin != null && readingAgeMin > MAX_READING_AGE_MIN
  const dry = moisture != null && moisture < threshold

  return (
    <article className="card" aria-label={`Plot ${id}`}>
      <div className="title-row">
        <h2>Plot {id}: {crop}</h2>
        {demo && <DemoTag />}
      </div>
      <p className="muted">{day == null ? 'Add the planting date in Plots.' : `Day ${day}, ${stage}`}</p>

      {readingAgeMin == null && <p className="warn-text">No reading yet</p>}
      {readingAgeMin != null && moisture == null && <p className="warn-text">Moisture sensor not working. Check its wiring.</p>}
      {moisture != null && (
        <>
          <p className="big">{moisture}% <span className="muted">moisture, {dry ? 'dry' : 'wet enough'}</span></p>
          <div className={`bar ${dry ? 'dry' : ''}`} aria-hidden="true">
            <i style={{ width: `${moisture}%` }} /><b style={{ left: `${threshold}%` }} />
          </div>
        </>
      )}
      <p className="muted">
        <span>{soilTempC == null ? 'No soil temperature' : `Soil ${soilTempC} °C`}</span>
        {readingAgeMin != null && <span className={old ? 'warn-text' : ''}>{old ? `Old reading: ${ago(readingAgeMin)}` : ago(readingAgeMin)}</span>}
      </p>

      <p className="outcome">{job ? <JobLink job={job} /> : whyNoJob(plot)}</p>
    </article>
  )
}

function JobLink({ job }) {
  const text = {
    suggested: `Needs ${job.litres} L. Look and approve`,
    approved: `${job.litres} L approved, waiting for the machine`,
    unknown: 'Contact was lost. Your answer is needed',
  }[job.status] ?? `Job running: ${job.litresDelivered} of ${job.litres} L`
  return <a href="#jobs">{text}</a>
}
