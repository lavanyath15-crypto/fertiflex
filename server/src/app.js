import cookieParser from 'cookie-parser'
import express from 'express'
import { createAuth } from './auth.js'
import { JobError } from './jobs.js'
import { deviceRoutes } from './routes/device.js'
import { farmerRoutes } from './routes/farmer.js'
import { historyRoutes } from './routes/history.js'
import { InvalidInput } from './validate.js'

export function createApp({ config, now = () => new Date(), webDir = null }) {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' })
    next()
  })

  const auth = createAuth(config, now)
  const api = express.Router()
  api.use(cookieParser())
  // Keys and sessions are checked before a request body is read.
  api.use('/device', auth.requireDevice, express.json({ limit: '20kb' }), deviceRoutes(now))
  api.use(express.json({ limit: '50kb' }), auth.router)
  api.use(auth.requireFarmer, farmerRoutes(now), historyRoutes(now))
  api.use((_req, res) => res.status(404).json({ error: { code: 'notFound', message: 'There is nothing at this address.' } }))
  app.use('/api', api)

  if (webDir) {
    app.use(express.static(webDir))
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: webDir }))
  }

  app.use((error, _req, res, _next) => {
    if (error instanceof InvalidInput) {
      return res.status(400).json({ error: { code: 'invalid', field: error.field, message: error.message } })
    }
    if (error instanceof JobError) {
      return res.status(error.code === 'notFound' ? 404 : 409).json({ error: { code: error.code, message: error.message } })
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: { code: 'badRequest', message: 'This request could not be read.' } })
    }
    console.error(error)
    res.status(500).json({ error: { code: 'server', message: 'Something went wrong on the server. Try again.' } })
  })
  return app
}
