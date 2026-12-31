import { useCallback, useEffect, useRef, useState } from 'react'

export class ApiError extends Error {
  constructor({ code, message, field }) {
    super(message)
    this.code = code
    this.field = field
  }
}

const offline = () => new ApiError({ code: 'offline', message: 'Not connected to the Fertiflex server. Check that the laptop is on and on the same Wi-Fi.' })

let onSignedOut = () => {}
export const whenSignedOut = (callback) => { onSignedOut = callback }

export async function send(method, path, body) {
  let response, reply
  try {
    response = await fetch(path, {
      method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    reply = await response.json()
  } catch {
    throw offline()
  }
  if (response.ok) return reply
  if (response.status === 401 && path !== '/api/login') onSignedOut()
  throw new ApiError(reply.error)
}

export const get = (path) => send('GET', path)

// Loads `path` now and every `ms`. If a request fails, the last data stays.
export function usePolling(path, ms) {
  const [state, setState] = useState({ data: null, error: null })
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++latest.current
    const update = (change) => {
      if (request === latest.current) setState((old) => ({ ...old, ...change })) // ignore replies that arrive late
    }
    try {
      update({ data: await get(path), error: null })
    } catch (error) {
      update({ error })
    }
  }, [path])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, ms)
    return () => { clearInterval(timer); latest.current++ }
  }, [refresh, ms])

  return { ...state, refresh }
}
