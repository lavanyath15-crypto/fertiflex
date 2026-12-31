export const clock = (date) => new Date(date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

export function ago(minutes) {
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`
}

const STEP_NAMES = {
  CHECK: 'Check', FILL: 'Fill', DOSE: 'Dose', STIR: 'Stir', 'DOSE CHECK': 'Dose check',
  DELIVER: 'Deliver', METER: 'Meter', FLUSH: 'Flush', COMPLETE: 'Complete',
}
export const stepName = (step) => STEP_NAMES[step] ?? step

// Why a plot has no open job, in words.
export function whyNoJob({ lastDecision }) {
  if (!lastDecision) return 'Not checked yet today.'
  const { code, message } = lastDecision
  // That job has been closed since the check.
  if (message && code !== 'openJob') return message
  return 'No open job. Tap "Check now" for a new suggestion.'
}
