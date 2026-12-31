import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { fakeServer, job, overview, plot } from '../../test/fakes.js'
import { Jobs } from './Jobs.jsx'

const show = (openJobs, over = {}, refresh = vi.fn()) => {
  render(<Jobs overview={overview({ openJobs, ...over })} refresh={refresh} />)
  return refresh
}

test('a suggestion shows amounts, expiry and the numbers behind it', () => {
  show([job()])
  for (const text of ['13.3 L', '43.2 ml', '9.6 ml']) expect(screen.getByText(text)).toBeInTheDocument()
  expect(screen.getByText(/18:00/)).toBeInTheDocument()
  expect(screen.getByText(/5.2 × 1.15 = 6.0 mm/)).toBeInTheDocument()
  expect(screen.getByText(/28%.*60%/)).toBeInTheDocument()
  expect(screen.getByText(/0.34 g.*K₂O/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled()
  expect(screen.getByText('Demo values')).toBeInTheDocument()
})
test('a water-only job shows no stock amounts, and says why', () => {
  show([job({ mlA: 0, mlB: 0, reasons: { ...job().reasons, fertilizerNote: 'The last fertilizer dose was given 1 day ago.', shortfall: { p: 0, k: 0 } } })])
  expect(screen.queryByText(/ ml$/)).toBeNull()
  expect(screen.getByText(/1 day ago/)).toBeInTheDocument()
})
test('a job limited by the tank says more will follow', () => {
  show([job({ litres: 10 })])
  expect(screen.getByText(/3.3 L.*another job/)).toBeInTheDocument()
})
test('Approve sends once, even when tapped twice', async () => {
  let finish
  const { calls } = fakeServer({ 'POST /api/jobs/j1/approve': () => new Promise((r) => { finish = () => r({}) }) })
  const refresh = show([job()])
  const button = screen.getByRole('button', { name: 'Approve' })
  await userEvent.click(button)
  expect(button).toBeDisabled()
  await userEvent.click(button)
  expect(calls).toHaveLength(1)
  finish()
  await vi.waitFor(() => expect(refresh).toHaveBeenCalled())
})
test("the server's refusal is shown, and the list is refreshed", async () => {
  fakeServer({ 'POST /api/jobs/j1/approve': { status: 409, body: { error: { code: 'wet', message: 'The soil is already wet: 65%.' } } } })
  const refresh = show([job()])
  await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('already wet')
  expect(refresh).toHaveBeenCalled()
})
test('the message stays after the refused job has left the list', async () => {
  fakeServer({ 'POST /api/jobs/j1/approve': { status: 409, body: { error: { code: 'wet', message: 'The soil is already wet: 65%.' } } } })
  const { rerender } = render(<Jobs overview={overview({ openJobs: [job()] })} refresh={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await screen.findByRole('alert')
  rerender(<Jobs overview={overview()} refresh={() => {}} />)
  expect(screen.getByRole('alert')).toHaveTextContent('already wet')
})
test('an approved job can still be cancelled', async () => {
  const { calls } = fakeServer({ 'POST /api/jobs/j1/reject': {} })
  show([job({ status: 'approved' })])
  expect(screen.getByText(/waiting for the machine/i)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(calls[0].key).toBe('POST /api/jobs/j1/reject')
})
test('a running job shows its step and how much was delivered', () => {
  show([job({ status: 'running', step: 'DELIVER', litresDelivered: 7.4 })])
  expect(screen.getByText('Deliver').closest('li')).toHaveAttribute('aria-current', 'step')
  expect(screen.getByText(/7.4 of 13.3 L/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
})
test('a lost job asks the farmer to look first, then answer', async () => {
  const { calls } = fakeServer({ 'POST /api/jobs/j1/resolve': {} })
  show([job({ status: 'unknown', step: 'DELIVER' })])
  expect(screen.getByText(/check the plot/i)).toBeInTheDocument()
  expect(screen.getByText(/Was it delivered\?/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^No/ }))
  expect(calls[0]).toEqual({ key: 'POST /api/jobs/j1/resolve', body: { delivered: false } })
})
test('a lost job with fertilizer already dosed warns about the tank', () => {
  show([job({ status: 'unknown', step: 'DELIVER', mlADelivered: 43.2 })])
  expect(screen.getByText(/tank may still hold fertilizer/i)).toBeInTheDocument()
})
test('a job that replaces another says so', () => {
  show([job({ reasons: { ...job().reasons, replaces: true } })])
  expect(screen.getByText(/replaces an earlier one/i)).toBeInTheDocument()
})
test('"already has an open job" is not shown once that job is closed', () => {
  const lastDecision = { kind: 'blocked', code: 'openJob', message: 'This plot already has an open job.', at: '' }
  show([], { plots: [plot({ lastDecision })] })
  expect(screen.getByText(/No open job/)).toBeInTheDocument()
})
test('plots without a job are listed with their reason', () => {
  const lastDecision = { kind: 'notNeeded', code: 'noNeed', message: 'This plot has had enough water today.', at: '' }
  show([job()], { plots: [plot(), plot({ id: 'B', lastDecision })] })
  expect(screen.getByText(/enough water today/)).toBeInTheDocument()
})
