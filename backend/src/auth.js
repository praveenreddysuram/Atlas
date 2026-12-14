import jwt from 'jsonwebtoken'

const COOKIE_NAME = 'auth_token'
import { jwtSecret } from './config.js'
import { createSession, sessionExists, revokeSession } from './store.js'
const TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
}

export function signToken(user, remember = false) {
  const seconds = remember ? TOKEN_MAX_AGE_SECONDS : 60 * 60 * 12
  const sessionId = createSession(user.id, seconds)
  return jwt.sign({ sub: user.id, jti: sessionId }, jwtSecret, { algorithm: 'HS256', expiresIn: seconds })
}
export function verifyToken(token) {
  let payload
  try { payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }) }
  catch { return null }
  if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') return null
  return sessionExists(payload.jti, payload.sub) ? payload : null
}
export function revokeToken(token) {
  const payload = token ? verifyToken(token) : null
  if (payload) revokeSession(payload.jti)
}
export function setAuthCookie(res, token, remember = false) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, ...(remember ? { maxAge: TOKEN_MAX_AGE_SECONDS * 1000 } : {}) })
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions)
}

export function getTokenFromRequest(req) {
  const cookieToken = req.cookies?.[COOKIE_NAME]
  if (cookieToken) return cookieToken

  const authorization = req.get('authorization')
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7).trim()

  return null
}
