import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { fakeServer } from '../../test/fakes.js'
import { History } from './History.jsx'

beforeEach(() => vi.setSystemTime(new Date('2026-11-12T12:00:00+05:30')))

const week = 'plot=&from=2026-11-06&to=2026-11-12'
const jobs = { more: false, rows: [
  { suggestedAt: '2026-11-12T00:30:00Z', plot: 'A', status: 'done', litres: 13.3, litresDelivered: 13.2, mlADelivered: 43.2, mlBDelivered: 9.6, fault: null },
] }

test('starts with the jobs of the last 7 days', async () => {
  fakeServer({ [`GET /api/history?type=jobs&${week}`]: jobs })
  render(<History />)
  expect(await screen.findByText('13.2 of 13.3 L')).toBeInTheDocument()
  expect(screen.getByText(/12 Nov.*06:00/)).toBeInTheDocument()
})
test('filters are used for the list and for the CSV file', async () => {
  fakeServer({
    [`GET /api/history?type=jobs&${week}`]: jobs,
    [`GET /api/history?type=readings&${week}`]: { more: false, rows: [{ at: '2026-11-12T02:30:00Z', plot: 'A', moisture: 28, soilTempC: null }] },
    'GET /api/history?type=readings&plot=B&from=2026-11-06&to=2026-11-12': { more: false, rows: [] },
    'GET /api/history?type=readings&plot=B&from=2026-11-01&to=2026-11-12': { more: false, rows: [] },
  })
  render(<History />)
  await userEvent.click(screen.getByRole('button', { name: 'Readings' }))
  expect(await screen.findByText('28%')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Plot'), 'B')
  expect(await screen.findByText(/Nothing was recorded/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } })
  expect(screen.getByRole('link', { name: /CSV/ })).toHaveAttribute('href', '/api/history.csv?type=readings&plot=B&from=2026-11-01&to=2026-11-12')
})
test('says when the list was cut short', async () => {
  fakeServer({ [`GET /api/history?type=jobs&${week}`]: { ...jobs, more: true } })
  render(<History />)
  expect(await screen.findByText(/newest 500.*CSV/i)).toBeInTheDocument()
})
test('shows an error instead of an empty list', async () => {
  fakeServer({ [`GET /api/history?type=jobs&${week}`]: () => { throw new TypeError('Failed to fetch') } })
  render(<History />)
  expect(await screen.findByRole('alert')).toHaveTextContent(/Not connected/)
  expect(screen.queryByText(/Nothing was recorded/)).toBeNull()
})
