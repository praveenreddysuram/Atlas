import { startModel, stopModel } from './models.js'
import { chatRouter } from './chats.js'
import { port as PORT, trustedProxies } from './config.js'
import cookieParser from 'cookie-parser'
import bcrypt from 'bcryptjs'
import express from 'express'

import { clearAuthCookie, getTokenFromRequest, setAuthCookie, signToken, verifyToken, revokeToken } from './auth.js'
import { db, consumeAttempt, createUser, DuplicateEmailError, findUserByEmail, findUserById, publicUser } from './store.js'
import { parseLogin, parseRegister } from './validate.js'

export const app = express()
const BCRYPT_ROUNDS = 10
const startedAt = Date.now()

app.disable('x-powered-by')
app.set('trust proxy', trustedProxies)
app.use('/api/chats/dictate', express.json({limit:'3mb'}))
app.use('/api/chats/temporary', express.json({limit:'512kb'}))
app.use('/api/chats/:id/messages', express.json({limit:'64kb'}))
app.use('/api/chats/restore', express.json({ limit: '128mb' }))
app.use('/api/chats/:id/documents', express.json({ limit: '8mb' }))
app.use(express.json({ limit: '20kb' }))
app.use(cookieParser())

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  res.set('X-Content-Type-Options', 'nosniff')
  // Same-origin browser requests only; non-browser API clients may omit Origin.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin')) {
    const expected = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`
    if (req.get('origin') !== expected) return res.status(403).json({ error: 'Origin not allowed.' })
  }
  next()
})
function rateLimit({ max, windowMs }) {
  return (req, res, next) => {
    const entry = consumeAttempt(req.ip || 'unknown', windowMs)
    if (entry.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000))))
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' })
    }
    next()
  }
}

const authRateLimit = rateLimit({ max: 30, windowMs: 15 * 60 * 1000 })

const healthHandler = (req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    service: 'atlas-ai-api',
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

    revokeToken(getTokenFromRequest(req))
    setAuthCookie(res, signToken(user, value.remember), value.remember)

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

    revokeToken(getTokenFromRequest(req))
    setAuthCookie(res, signToken(user, value.remember), value.remember)

    return res.json({
      message: 'Signed in.',
      user: publicUser(user),
    })
  } catch (error) {
    return next(error)
  }
})

app.post('/api/auth/logout', (req, res) => {
  revokeToken(getTokenFromRequest(req))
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

app.patch('/api/auth/me', (req, res) => {
  const token = getTokenFromRequest(req)
  const payload = token && verifyToken(token)
  if (!payload || !findUserById(payload.sub)) return res.status(401).json({ error: 'Please sign in first.' })
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Use a name between 2 and 80 characters.' })
  db.prepare('UPDATE users SET name=? WHERE id=?').run(name, payload.sub)
  res.json({ user: publicUser(findUserById(payload.sub)) })
})

app.use('/api/chats', chatRouter)

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' })
})

app.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' })

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' })
  }

  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: 'Invalid request.' })
  console.error('[api]', error.message)
  return res.status(500).json({ error: 'Something went wrong on the server.' })
})

export const server = app.listen(PORT, process.env.BIND_HOST || '127.0.0.1', (error) => {
  if (error) {
    console.error(`Could not start API on port ${PORT}: ${error.message}`)
    process.exitCode = 1
    return
  }
  console.log(`Auth API listening on http://localhost:${server.address().port}`)
})

startModel().catch(error => console.error('Local model:', error.message))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopModel(); server.close(); process.exit(0) })
