import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeServer } from '../../test/fakes.js'
import { Plots } from './Plots.jsx'

const crop = (name) => ({ name, kc: [0.6, 1.15, 0.8], season: { n: 200, p: 100, k: 100 }, source: '' })
const settings = {
  timezone: 'Asia/Kolkata', efficiency: 0.9, basal: { n: 0.33, p: 0.5, k: 0.33 }, stageShare: [0.3, 0.4, 0.3], dosesPerStage: 8,
  stageDays: [30, 30, 60], rainHoldMm: 10, coldHoldC: 15, soilLimits: { n: [280, 560], p: [10, 25], k: [110, 280] },
  location: null, tankLitres: null, pumpMlPerSec: { a: null, b: null }, minDoseMl: null, stockA: { n: null }, stockB: { p: null, k: null },
  crops: { tomato: crop('Tomato'), chilli: crop('Chilli') },
}
const plot = (id, over) => ({
  id, crop: 'tomato', areaM2: null, plantingDay: null, soilTest: null, threshold: 60, soilDry: 3000, soilWet: 1200,
  fertilizerMissing: ['strength of stock A', 'soil test'], ...over,
})
async function show(routes = {}) {
  const server = fakeServer({ 'GET /api/plots/A': plot('A'), 'GET /api/plots/B': plot('B', { fertilizerMissing: [] }), 'GET /api/settings': settings, ...routes })
  render(<Plots refresh={() => {}} />)
  return { ...server, a: within(await screen.findByRole('form', { name: 'Plot A' })), machine: within(screen.getByRole('form', { name: 'Machine and crop settings' })) }
}
const sentBody = (calls, key) => calls.find((c) => c.key === key)?.body

test('saves only what was changed, as numbers, so an old form cannot undo newer settings', async () => {
  const { a, calls } = await show({ 'PUT /api/plots/A': plot('A', { areaM2: 2.5 }) })
  await userEvent.type(a.getByLabelText(/Area/), '2.5')
  await userEvent.click(a.getByRole('button', { name: 'Save' }))
  expect(await a.findByText('Saved')).toBeInTheDocument()
  expect(sentBody(calls, 'PUT /api/plots/A')).toEqual({ areaM2: 2.5 })
})
test("the server's error appears beside its field, and what was typed stays", async () => {
  const { a } = await show({ 'PUT /api/plots/A': { status: 400, body: { error: { code: 'invalid', field: 'soilTest.p', message: 'Enter 0 or more.' } } } })
  await userEvent.type(a.getByLabelText(/Phosphorus/), '-4')
  await userEvent.click(a.getByRole('button', { name: 'Save' }))
  expect(await a.findByText('Enter 0 or more.')).toBeInTheDocument()
  expect(a.getByLabelText(/Phosphorus/)).toHaveAccessibleDescription(/Enter 0 or more/)
  expect(a.getByLabelText(/Phosphorus/)).toHaveValue(-4)
})
test('a value that was set before cannot be silently emptied', async () => {
  const error = { status: 400, body: { error: { code: 'invalid', field: 'areaM2', message: 'Enter a number.' } } }
  const { a, calls } = await show({ 'GET /api/plots/A': plot('A', { areaM2: 2 }), 'PUT /api/plots/A': error })
  await userEvent.clear(a.getByLabelText(/Area/))
  await userEvent.click(a.getByRole('button', { name: 'Save' }))
  expect(await a.findByText('Enter a number.')).toBeInTheDocument()
  expect(sentBody(calls, 'PUT /api/plots/A').areaM2).toBeNull()
})
test('what is missing for fertilizer is listed', async () => {
  const { a } = await show()
  expect(a.getByText(/Fertilizer is off until you add/)).toHaveTextContent(/strength of stock A.*soil test/)
  expect(within(screen.getByRole('form', { name: 'Plot B' })).queryByText(/Fertilizer is off/)).toBeNull()
})
test('percentages are shown as percent and sent as shares', async () => {
  const { machine, calls } = await show({ 'PUT /api/settings': settings })
  const field = machine.getByLabelText(/Flowering share/)
  expect(field).toHaveValue(40)
  await userEvent.clear(field)
  await userEvent.type(field, '45')
  await userEvent.click(machine.getByRole('button', { name: 'Save' }))
  await machine.findByText('Saved')
  const body = sentBody(calls, 'PUT /api/settings')
  expect(body).toEqual({ stageShare: [0.3, 0.45, 0.3] })
})
test('changing crop numbers without a source shows the error at the source field', async () => {
  const message = 'Say where these numbers come from.'
  const { machine } = await show({ 'PUT /api/settings': { status: 400, body: { error: { code: 'invalid', field: 'crops.tomato.source', message } } } })
  await userEvent.click(machine.getByRole('button', { name: 'Save' }))
  expect(await machine.findByText(message)).toBeVisible()
  expect(machine.getByLabelText(/Tomato.*source/i)).toHaveAccessibleDescription(new RegExp(message))
})
test('an emptied soil test is sent as none', async () => {
  const { a, calls } = await show({ 'GET /api/plots/A': plot('A', { soilTest: { n: 1, p: 2, k: 3 } }), 'PUT /api/plots/A': plot('A') })
  for (const name of [/Nitrogen/, /Phosphorus/, /Potassium/]) await userEvent.clear(a.getByLabelText(name))
  await userEvent.click(a.getByRole('button', { name: 'Save' }))
  await a.findByText('Saved')
  expect(sentBody(calls, 'PUT /api/plots/A')).toEqual({ soilTest: null })
})
test('changed crop numbers are sent with the crop names', async () => {
  const { machine, calls } = await show({ 'PUT /api/settings': settings })
  await userEvent.type(machine.getByLabelText(/Tomato.*source/i), 'KVK')
  await userEvent.click(machine.getByRole('button', { name: 'Save' }))
  await machine.findByText('Saved')
  const { crops } = sentBody(calls, 'PUT /api/settings')
  expect(crops.tomato).toEqual({ ...settings.crops.tomato, source: 'KVK' })
  expect(crops.chilli.name).toBe('Chilli')
})
test('demo crop numbers are labelled until every crop has a source', async () => {
  const { machine } = await show()
  expect(machine.getByText('Demo values')).toBeInTheDocument()
})
test('a lost connection is shown and nothing typed is lost', async () => {
  const { a } = await show({ 'PUT /api/plots/A': () => { throw new TypeError('Failed to fetch') } })
  await userEvent.type(a.getByLabelText(/Area/), '7')
  await userEvent.click(a.getByRole('button', { name: 'Save' }))
  expect(await a.findByRole('alert')).toHaveTextContent(/Not connected/)
  expect(a.getByLabelText(/Area/)).toHaveValue(7)
})
