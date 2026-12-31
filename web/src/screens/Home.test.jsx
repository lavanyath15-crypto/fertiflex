import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { fakeServer, job, overview, plot } from '../../test/fakes.js'
import { Home } from './Home.jsx'

const show = (over, refresh = vi.fn()) => {
  render(<Home overview={overview(over)} refresh={refresh} />)
  return within(screen.getByRole('article', { name: 'Plot A' }))
}

test('a plot shows its crop, day, stage, moisture, soil temperature and reading age', () => {
  const card = show()
  for (const text of [/Tomato/, /Day 42/, /flowering/, /28%/, /24 °C/, /2 min ago/]) expect(card.getByText(text)).toBeInTheDocument()
})
test('demo crops are labelled, real ones are not', () => {
  const card = show({ plots: [plot(), plot({ id: 'B', demo: false })] })
  expect(card.getByText('Demo values')).toBeInTheDocument()
  expect(within(screen.getByRole('article', { name: 'Plot B' })).queryByText('Demo values')).toBeNull()
})
test('an old reading is called old', () => {
  expect(show({ plots: [plot({ readingAgeMin: 45 })] }).getByText(/Old reading.*45 min ago/)).toBeInTheDocument()
})
test('a missing or broken sensor is said in words, never shown as 0%', () => {
  const card = show({ plots: [plot({ moisture: null, readingAgeMin: 1, soilTempC: null })] })
  expect(card.getByText(/Moisture sensor not working/)).toBeInTheDocument()
  expect(card.getByText(/No soil temperature/)).toBeInTheDocument()
  expect(card.queryByText(/0%/)).toBeNull()
})
test('a plot that has never been measured says so', () => {
  expect(show({ plots: [plot({ moisture: null, readingAgeMin: null })] }).getByText(/No reading yet/)).toBeInTheDocument()
})
test('a plot without a job shows why', () => {
  const lastDecision = { kind: 'notNeeded', code: 'wet', message: 'The soil is already wet: 65%, and the limit is 60%.', at: '' }
  expect(show({ plots: [plot({ lastDecision })] }).getByText(/already wet/)).toBeInTheDocument()
})
test('a waiting job links to the Jobs screen', () => {
  expect(show({ openJobs: [job()] }).getByRole('link', { name: /13.3 L.*approve/i })).toHaveAttribute('href', '#jobs')
})
test.each([
  [{ online: true, state: 'IDLE' }, /online.*idle/i],
  [{ online: true, state: 'DELIVER' }, /running.*deliver/i],
  [{ online: false, state: 'IDLE', lastSeenAt: null }, /offline/i],
  [{ online: true, state: 'FAULT', fault: 'No flow to the plot' }, /No flow to the plot.*machine/i],
])('the machine status is written out: %j', (device, text) => {
  show({ device })
  expect(screen.getByRole('status', { name: 'Machine' })).toHaveTextContent(text)
})
test('missing weather is said, not shown as zero', () => {
  show({ weather: null })
  expect(screen.getByText(/weather is not available/i)).toBeInTheDocument()
})
test('Check now asks the server and refreshes', async () => {
  const { calls } = fakeServer({ 'POST /api/check-now': {} })
  const refresh = vi.fn()
  show({}, refresh)
  await userEvent.click(screen.getByRole('button', { name: 'Check now' }))
  expect(calls).toHaveLength(1)
  expect(refresh).toHaveBeenCalled()
})
