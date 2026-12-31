import { useEffect, useState } from 'react'
import { get } from '../api.js'

const TYPES = { jobs: 'Jobs', readings: 'Readings', faults: 'Faults' }
const RESULTS = { suggested: 'waiting for you', sent: 'sent', unknown: 'contact lost' }

const day = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((x) => String(x).padStart(2, '0')).join('-')
const daysAgo = (n) => { const date = new Date(); date.setDate(date.getDate() - n); return day(date) }
const when = (date) => new Date(date).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const JOB_COLUMNS = {
  Time: (r) => when(r.suggestedAt),
  Plot: (r) => r.plot,
  Result: (r) => RESULTS[r.status] ?? r.status,
  Water: (r) => `${r.litresDelivered} of ${r.litres} L`,
  'Stock A': (r) => (r.mlADelivered ? `${r.mlADelivered} ml` : '–'),
  'Stock B': (r) => (r.mlBDelivered ? `${r.mlBDelivered} ml` : '–'),
}
const COLUMNS = {
  jobs: JOB_COLUMNS,
  faults: { Time: JOB_COLUMNS.Time, Plot: JOB_COLUMNS.Plot, Fault: (r) => r.fault, Water: JOB_COLUMNS.Water },
  readings: {
    Time: (r) => when(r.at),
    Plot: (r) => r.plot,
    Moisture: (r) => (r.moisture == null ? 'sensor error' : `${r.moisture}%`),
    'Soil temperature': (r) => (r.soilTempC == null ? '–' : `${r.soilTempC} °C`),
  },
}

export function History() {
  const [filter, setFilter] = useState(() => ({ type: 'jobs', plot: '', from: daysAgo(6), to: daysAgo(0) }))
  const [result, setResult] = useState({})
  const query = new URLSearchParams(filter).toString()

  useEffect(() => {
    let current = true
    const show = (value) => { if (current) setResult({ query, ...value }) }
    get(`/api/history?${query}`).then((data) => show({ data }), (error) => show({ error }))
    return () => { current = false }
  }, [query])

  const set = (change) => setFilter((old) => ({ ...old, ...change }))
  const { data, error } = result.query === query ? result : {} // never show old rows under a new filter
  const columns = Object.entries(COLUMNS[filter.type])

  return (
    <>
      <div className="title-row">
        <h1>History</h1>
        <a className="button" href={`/api/history.csv?${query}`} download>Download CSV</a>
      </div>
      <div className="card filters">
        <div className="tabs" role="group" aria-label="Show">
          {Object.entries(TYPES).map(([type, label]) => (
            <button key={type} aria-pressed={filter.type === type} onClick={() => set({ type })}>{label}</button>
          ))}
        </div>
        <label>Plot
          <select value={filter.plot} onChange={(e) => set({ plot: e.target.value })}>
            <option value="">Both</option><option value="A">A</option><option value="B">B</option>
          </select>
        </label>
        <label>From<input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>To<input type="date" value={filter.to} min={filter.from} onChange={(e) => set({ to: e.target.value })} /></label>
      </div>
      {error && <p role="alert" className="notice bad">{error.message}</p>}
      {!data && !error && <p>Loading…</p>}
      {data?.rows.length === 0 && <p className="card">Nothing was recorded on these days.</p>}
      {data?.rows.length > 0 && (
        <div className="card table">
          <table>
            <thead><tr>{columns.map(([name]) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{data.rows.map((row, i) => <tr key={i}>{columns.map(([name, cell]) => <td key={name}>{cell(row)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {data?.more && <p className="muted">This shows the newest 500. Download the CSV to get all of them.</p>}
    </>
  )
}
