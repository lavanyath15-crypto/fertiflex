import { useState } from 'react'
import { send } from '../api.js'

export function Login({ onSignedIn }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await send('POST', '/api/login', { password })
      onSignedIn()
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <form className="login card" onSubmit={submit}>
      <h1>Fertiflex</h1>
      <label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p role="alert" className="notice bad">{error}</p>}
      <button className="primary" disabled={busy}>Sign in</button>
    </form>
  )
}
