import cookieParser from 'cookie-parser'
import bcrypt from 'bcryptjs'
import express from 'express'

import { clearAuthCookie, getTokenFromRequest, setAuthCookie, signToken, verifyToken } from './auth.js'
import { createUser, DuplicateEmailError, findUserByEmail, findUserById, publicUser } from './store.js'
import { parseLogin, parseRegister } from './validate.js'

const app = express()
const PORT = Number(process.env.PORT || 3001)
const BCRYPT_ROUNDS = 10
const startedAt = Date.now()

app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(express.json({ limit: '20kb' }))
app.use(cookieParser())

const attempts = new Map()

function rateLimit({ max, windowMs }) {
  return (req, res, next) => {
    const key = req.ip || 'unknown'
    const now = Date.now()
    const entry = attempts.get(key) || { count: 0, resetAt: now + windowMs }

    if (now > entry.resetAt) {
      entry.count = 0
      entry.resetAt = now + windowMs
    }

    entry.count += 1
    attempts.set(key, entry)

    if (entry.count > max) {
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' })
    }

    return next()
  }
}

const authRateLimit = rateLimit({ max: 30, windowMs: 15 * 60 * 1000 })

const healthHandler = (req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    service: 'auth-ui-api',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
  })
}

app.get('/health', healthHandler)
app.get('/api/health', healthHandler)

app.post('/api/auth/register', authRateLimit, async (req, res, next) => {
  try {
    const { value, errors } = parseRegister(req.body)

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Please fix the highlighted fields.', errors })
    }

    const passwordHash = await bcrypt.hash(value.password, BCRYPT_ROUNDS)

    let user
    try {
      user = await createUser({ name: value.name, email: value.email, passwordHash })
    } catch (error) {
      if (error instanceof DuplicateEmailError) {
        return res.status(409).json({ error: error.message, errors: { email: error.message } })
      }
      throw error
    }

    setAuthCookie(res, signToken(user))

    return res.status(201).json({
      message: 'Account created.',
      user: publicUser(user),
    })
  } catch (error) {
    return next(error)
  }
})

app.post('/api/auth/login', authRateLimit, async (req, res, next) => {
  try {
    const { value, errors } = parseLogin(req.body)

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Please fix the highlighted fields.', errors })
    }

    const user = await findUserByEmail(value.email)
    const passwordMatches = user ? await bcrypt.compare(value.password, user.passwordHash) : false

    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password.' })
    }

    setAuthCookie(res, signToken(user))

    return res.json({
      message: 'Signed in.',
      user: publicUser(user),
    })
  } catch (error) {
    return next(error)
  }
})

app.post('/api/auth/logout', (req, res) => {
  clearAuthCookie(res)
  res.json({ message: 'Signed out.' })
})

app.get('/api/auth/me', async (req, res, next) => {
  try {
    const token = getTokenFromRequest(req)
    const payload = token ? verifyToken(token) : null

    if (!payload) {
      return res.status(401).json({ error: 'You need to sign in first.' })
    }

    const user = await findUserById(payload.sub)

    if (!user) {
      return res.status(401).json({ error: 'Your account no longer exists.' })
    }

    return res.json({ user: publicUser(user) })
  } catch (error) {
    return next(error)
  }
})

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' })
})

app.use((error, req, res, next) => {
  console.error('[api]', error)

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' })
  }

  return res.status(500).json({ error: 'Something went wrong on the server.' })
})

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Auth API listening on http://localhost:${PORT}`)
})
