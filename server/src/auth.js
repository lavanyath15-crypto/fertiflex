import { createHash, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import jwt from 'jsonwebtoken'
import { Device } from './models.js'

const WEEK_S = 7 * 24 * 60 * 60
const COOKIE = 'session'

// Hashing first gives equal lengths, so the comparison time reveals nothing.
const hash = (text) => createHash('sha256').update(text).digest()
const sameSecret = (given, expected) => typeof given === 'string' && timingSafeEqual(hash(given), hash(expected))

const refuse = (res, message) => res.status(401).json({ error: { code: 'signedOut', message } })

export function createAuth({ farmerPassword, deviceKey, sessionSecret }, now) {
  const cookie = { httpOnly: true, sameSite: 'strict', path: '/' }
  const router = Router()

  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { code: 'tooManyTries', message: 'Too many wrong passwords. Try again in 15 minutes.' } }),
  })
  router.post('/login', limiter, (req, res) => {
    if (!sameSecret(req.body?.password, farmerPassword)) return refuse(res, 'That password is not right.')
    const token = jwt.sign({ role: 'farmer' }, sessionSecret, { expiresIn: WEEK_S })
    res.cookie(COOKIE, token, { ...cookie, maxAge: WEEK_S * 1000 }).json({ ok: true })
  })
  router.post('/logout', (_req, res) => res.clearCookie(COOKIE, cookie).json({ ok: true }))

  const requireFarmer = (req, res, next) => {
    try {
      jwt.verify(req.cookies[COOKIE], sessionSecret, { algorithms: ['HS256'] })
    } catch {
      return refuse(res, 'Sign in first.')
    }
    next()
  }

  // Any request with the right key also shows that the machine is online.
  const requireDevice = async (req, res, next) => {
    if (!sameSecret(req.get('X-Device-Key'), deviceKey)) return refuse(res, 'The device key is missing or wrong.')
    await Device.updateOne({ _id: 'main' }, { lastSeenAt: now() })
    next()
  }

  return { router, requireFarmer, requireDevice }
}
