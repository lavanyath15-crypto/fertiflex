import { useEffect, useState } from 'react'
import { send, usePolling, whenSignedOut } from './api.js'
import { History } from './screens/History.jsx'
import { Home } from './screens/Home.jsx'
import { Jobs } from './screens/Jobs.jsx'
import { Login } from './screens/Login.jsx'
import { Plots } from './screens/Plots.jsx'

const SCREENS = { home: ['Home', Home], jobs: ['Jobs', Jobs], plots: ['Plots', Plots], history: ['History', History] }

function useScreen() {
  const read = () => (Object.hasOwn(SCREENS, window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'home')
  const [screen, setScreen] = useState(read)
  useEffect(() => {
    const update = () => setScreen(read())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return screen
}

export function App() {
  const [signedOut, setSignedOut] = useState(false)
  useEffect(() => whenSignedOut(() => setSignedOut(true)), [])
  return signedOut ? <Login onSignedIn={() => setSignedOut(false)} /> : <Main onSignOut={() => setSignedOut(true)} />
}

function Main({ onSignOut }) {
  const screen = useScreen()
  const { data: overview, error, refresh } = usePolling('/api/overview', 5000)
  const waiting = overview?.openJobs.filter((j) => ['suggested', 'unknown'].includes(j.status)).length ?? 0
  const Screen = SCREENS[screen][1]

  async function signOut() {
    await send('POST', '/api/logout').catch(() => {})
    onSignOut()
  }

  return (
    <div className="app">
      <header className="top">
        <span className="brand">Fertiflex</span>
        <button className="quiet" onClick={signOut}>Sign out</button>
      </header>
      <nav aria-label="Main">
        {Object.entries(SCREENS).map(([key, [label]]) => (
          <a key={key} href={`#${key}`} aria-current={key === screen ? 'page' : undefined}>
            {label}
            {key === 'jobs' && waiting > 0 && <span className="count">{waiting}</span>}
          </a>
        ))}
      </nav>
      <main>
        {error && error.code !== 'signedOut' && (
          <p role="alert" className="notice bad">{error.message}{overview && ' Showing the last data received.'}</p>
        )}
        {overview ? <Screen overview={overview} refresh={refresh} /> : !error && <p>Loading…</p>}
      </main>
    </div>
  )
}
