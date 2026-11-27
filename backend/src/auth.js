import jwt from 'jsonwebtoken'

const COOKIE_NAME = 'auth_token'
const TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-me'

if (!process.env.JWT_SECRET) {
  console.warn('[auth] JWT_SECRET is not set. Using a development fallback secret.')
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: TOKEN_MAX_AGE_SECONDS,
  })
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET)
  } catch {
    return null
  }
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions,
    maxAge: TOKEN_MAX_AGE_SECONDS * 1000,
  })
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
