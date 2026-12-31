import { useEffect, useId, useState } from 'react'
import { get, send } from '../api.js'
import { toData, toText } from '../fields.js'
import { DemoTag } from './Home.jsx'

const plotFields = (crops) => [
  { path: 'crop', label: 'Crop', type: 'select', options: Object.entries(crops).map(([key, crop]) => [key, crop.name]) },
  { path: 'areaM2', label: 'Area', unit: 'm²' },
  { path: 'plantingDay', label: 'Planting date', type: 'date' },
  { path: 'threshold', label: 'Water below this moisture', unit: '%' },
  { path: 'soilTest.n', label: 'Nitrogen (N), soil test', unit: 'kg/ha' },
  { path: 'soilTest.p', label: 'Phosphorus (P), soil test', unit: 'kg/ha' },
  { path: 'soilTest.k', label: 'Potassium (K), soil test', unit: 'kg/ha' },
  { path: 'soilDry', label: 'Sensor number in dry soil', hint: 'SOIL_DRY from your calibration' },
  { path: 'soilWet', label: 'Sensor number in wet soil', hint: 'SOIL_WET from your calibration' },
]

const MACHINE = [
  { path: 'location.lat', label: 'Farm latitude', hint: 'Right-click your farm in an online map to see both numbers' },
  { path: 'location.lon', label: 'Farm longitude' },
  { path: 'tankLitres', label: 'Usable volume of the mixing tank', unit: 'L' },
  { path: 'pumpMlPerSec.a', label: 'Dosing pump A', unit: 'ml per second', hint: 'The ESP32 code needs the same two pump numbers' },
  { path: 'pumpMlPerSec.b', label: 'Dosing pump B', unit: 'ml per second' },
  { path: 'minDoseMl', label: 'Smallest dose the pumps measure well', unit: 'ml' },
  { path: 'stockA.n', label: 'Stock A: nitrogen (N)', unit: 'g per L', hint: 'Grams of fertilizer per litre × % N ÷ 100. For example 200 × 15.5 ÷ 100 = 31' },
  { path: 'stockB.p', label: 'Stock B: phosphate (P₂O₅)', unit: 'g per L' },
  { path: 'stockB.k', label: 'Stock B: potash (K₂O)', unit: 'g per L' },
]

const STAGES = ['Vegetative', 'Flowering', 'Fruiting']
const cropFields = ([key, { name }]) => [
  ...STAGES.map((stage, i) => ({ path: `crops.${key}.kc.${i}`, label: `${name} Kc, ${stage.toLowerCase()}` })),
  { path: `crops.${key}.season.n`, label: `${name} N per season`, unit: 'kg/ha' },
  { path: `crops.${key}.season.p`, label: `${name} P₂O₅ per season`, unit: 'kg/ha' },
  { path: `crops.${key}.season.k`, label: `${name} K₂O per season`, unit: 'kg/ha' },
  { path: `crops.${key}.source`, label: `${name} source of these numbers`, type: 'text', hint: 'Filling this in removes the "Demo values" label' },
]

const RULES = [
  { path: 'efficiency', label: 'Drip efficiency', unit: '%', percent: true },
  { path: 'rainHoldMm', label: 'Hold fertilizer above this rain', unit: 'mm' },
  { path: 'coldHoldC', label: 'Hold fertilizer below this soil temperature', unit: '°C' },
  { path: 'dosesPerStage', label: 'Doses per stage' },
  ...STAGES.map((stage, i) => ({ path: `stageDays.${i}`, label: `${stage} length`, unit: 'days' })),
  ...STAGES.map((stage, i) => ({ path: `stageShare.${i}`, label: `${stage} share of fertilizer`, unit: '%', percent: true })),
  ...['n', 'p', 'k'].map((x) => ({ path: `basal.${x}`, label: `${x.toUpperCase()} given before planting`, unit: '%', percent: true })),
  ...['n', 'p', 'k'].flatMap((x) => [
    { path: `soilLimits.${x}.0`, label: `Soil ${x.toUpperCase()} is low below`, unit: 'kg/ha' },
    { path: `soilLimits.${x}.1`, label: `Soil ${x.toUpperCase()} is high above`, unit: 'kg/ha' },
  ]),
  { path: 'timezone', label: 'Time zone', type: 'text' },
]

// Only what the farmer changed is sent, so a form that was opened long ago on
// another phone cannot bring back old settings.
function changes(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])))
}

const plotBody = ({ soilTest, ...rest }) => ({
  ...rest,
  ...(soilTest && { soilTest: Object.values(soilTest).every((v) => v === null) ? null : soilTest }),
})
const settingsBody = ({ crops, ...rest }, settings) => ({
  ...rest,
  ...(crops && { crops: Object.fromEntries(Object.entries(crops).map(([key, crop]) => [key, { ...crop, name: settings.crops[key].name }])) }),
})

export function Plots({ refresh }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const loadPlots = () => Promise.all([get('/api/plots/A'), get('/api/plots/B')])
  useEffect(() => {
    Promise.all([loadPlots(), get('/api/settings')]).then(([plots, settings]) => setData({ plots, settings }), (e) => setError(e.message))
  }, [])
  if (error) return <p role="alert" className="notice bad">{error}</p>
  if (!data) return <p>Loading…</p>
  const { plots, settings } = data

  // The checklists depend on both forms, so they are loaded again after each save.
  // Text typed in the other forms is not touched.
  async function saved(result) {
    refresh()
    const fresh = await loadPlots().catch(() => plots)
    setData((old) => ({ plots: fresh, settings: result ?? old.settings }))
  }

  return (
    <>
      <h1>Plots</h1>
      {plots.map((plot) => (
        <Form
          key={plot.id}
          title={`Plot ${plot.id}`}
          groups={[{ fields: plotFields(settings.crops) }]}
          data={plot}
          save={async (values) => { const r = await send('PUT', `/api/plots/${plot.id}`, plotBody(values)); await saved(); return r }}
        >
          {plot.fertilizerMissing.length > 0 && (
            <p className="notice warn">Fertilizer is off until you add: {plot.fertilizerMissing.join(', ')}. Watering works without it.</p>
          )}
        </Form>
      ))}
      <Form
        title="Machine and crop settings"
        groups={[
          { fields: MACHINE },
          { title: 'Crop numbers', demo: Object.values(settings.crops).some((crop) => !crop.source), fields: Object.entries(settings.crops).flatMap(cropFields) },
          { title: 'Rules', fields: RULES },
        ]}
        data={settings}
        save={async (values) => { const r = await send('PUT', '/api/settings', settingsBody(values, settings)); await saved(r); return r }}
      />
    </>
  )
}

function Form({ title, groups, data, save, children }) {
  const fields = groups.flatMap((g) => g.fields)
  const [original, setOriginal] = useState(() => toText(data, fields))
  const [text, setText] = useState(original)
  const [status, setStatus] = useState({})
  const { busy, saved, error } = status

  // An error may name a whole group, such as 'stageShare'. It then goes to the first field in it.
  const errorPath = error?.field && fields.find(({ path }) => path === error.field || path.startsWith(`${error.field}.`))?.path

  async function submit(event) {
    event.preventDefault()
    setStatus({ busy: true })
    try {
      const result = await save(changes(toData(original, fields), toData(text, fields)))
      const now = toText(result, fields)
      setOriginal(now)
      setText(now)
      setStatus({ saved: true })
    } catch (problem) {
      setStatus({ error: problem })
    }
  }
  const change = (path, value) => {
    setText((old) => ({ ...old, [path]: value }))
    if (saved) setStatus({})
  }

  const grid = (group) => (
    <div className="fields">
      {group.map((field) => (
        <Field key={field.path} field={field} value={text[field.path]} onChange={change} error={field.path === errorPath ? error.message : ''} />
      ))}
    </div>
  )
  return (
    <form className="card" aria-label={title} onSubmit={submit} noValidate>
      <h2>{title}</h2>
      {children}
      {groups.map(({ title: heading, demo, fields: group }) => (heading
        ? <Section key={heading} heading={heading} demo={demo} hasError={group.some((f) => f.path === errorPath)}>{grid(group)}</Section>
        : <div key="main">{grid(group)}</div>
      ))}
      {error && !errorPath && <p role="alert" className="notice bad">{error.message}</p>}
      {errorPath && <p role="alert" className="notice bad">Not saved. One field needs a change.</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>Save</button>
        {saved && <span role="status" className="saved">Saved</span>}
      </div>
    </form>
  )
}

function Section({ heading, demo, hasError, children }) {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (hasError) setOpen(true) }, [hasError])
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{heading} {demo && <DemoTag />}</summary>
      {children}
    </details>
  )
}

function Field({ field, value, onChange, error }) {
  const id = useId()
  const { path, label, unit, hint, type = 'number', options } = field
  const shared = {
    id, value, onChange: (e) => onChange(path, e.target.value),
    'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-note` : undefined,
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}{unit && <span className="muted"> ({unit})</span>}</label>
      {type === 'select'
        ? <select {...shared}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        : <input {...shared} type={type} {...(type === 'number' && { step: 'any', inputMode: 'decimal' })} />}
      {(error || hint) && <p id={`${id}-note`} className={error ? 'field-error' : 'hint'}>{error || hint}</p>}
    </div>
  )
}
