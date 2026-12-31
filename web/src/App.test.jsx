import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { fakeServer, overview } from '../test/fakes.js'
import { App } from './App.jsx'

const signedOut = { status: 401, body: { error: { code: 'signedOut', message: 'Sign in first.' } } }

test('without a session the sign-in screen shows, and the right password opens the app', async () => {
  const { routes, calls } = fakeServer({ 'GET /api/overview': signedOut })
  routes['POST /api/login'] = () => { routes['GET /api/overview'] = overview(); return { ok: true } }
  render(<App />)
  await userEvent.type(await screen.findByLabelText('Password'), 'secret')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('article', { name: 'Plot A' })).toBeInTheDocument()
  expect(calls.find((c) => c.key === 'POST /api/login').body).toEqual({ password: 'secret' })
})
test('a wrong password shows the message', async () => {
  fakeServer({ 'GET /api/overview': signedOut, 'POST /api/login': { status: 401, body: { error: { code: 'signedOut', message: 'That password is not right.' } } } })
  render(<App />)
  await userEvent.type(await screen.findByLabelText('Password'), 'x')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('not right')
})
test('the data refreshes every 5 seconds', async () => {
  vi.useFakeTimers()
  const { calls } = fakeServer({ 'GET /api/overview': overview() })
  render(<App />)
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(calls).toHaveLength(1)
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(calls).toHaveLength(2)
})
test('a slow server still shows its data, because no new request starts while one is running', async () => {
  vi.useFakeTimers()
  const { calls } = fakeServer({ 'GET /api/overview': () => new Promise((r) => setTimeout(() => r(overview()), 8000)) })
  render(<App />)
  await act(() => vi.advanceTimersByTimeAsync(8000))
  expect(calls).toHaveLength(1)
  expect(screen.getByRole('article', { name: 'Plot A' })).toBeInTheDocument()
})
test('when the server cannot be reached, the last data stays with a warning', async () => {
  vi.useFakeTimers()
  const { routes } = fakeServer({ 'GET /api/overview': overview() })
  render(<App />)
  await act(() => vi.advanceTimersByTimeAsync(0))
  routes['GET /api/overview'] = () => { throw new TypeError('Failed to fetch') }
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(screen.getByRole('alert')).toHaveTextContent(/Not connected/)
  expect(screen.getByRole('article', { name: 'Plot A' })).toBeInTheDocument()
  routes['GET /api/overview'] = overview()
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(screen.queryByRole('alert')).toBeNull()
})
test('the first load failing says so instead of showing the sign-in screen', async () => {
  fakeServer({ 'GET /api/overview': () => { throw new TypeError('Failed to fetch') } })
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent(/Not connected/)
  expect(screen.queryByLabelText('Password')).toBeNull()
})
test('the menu switches screens and shows how many jobs need an answer', async () => {
  fakeServer({ 'GET /api/overview': overview({ openJobs: [{ ...overviewJob, status: 'suggested' }] }) })
  render(<App />)
  await userEvent.click(await screen.findByRole('link', { name: /Jobs.*1/ }))
  expect(await screen.findByRole('heading', { name: 'Jobs' })).toBeInTheDocument()
})
const overviewJob = {
  id: 'j1', plotId: 'A', litres: 5, mlA: 0, mlB: 0, expiresAt: '2026-11-12T12:30:00.000Z',
  reasons: { et0: 5, kc: 1, etc: 5, rain: 0, moisture: 28, threshold: 60, litresNeeded: 5, fertilizerNote: '', shortfall: { p: 0, k: 0 } },
}
