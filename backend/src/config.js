import { randomBytes } from 'node:crypto'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'

try { loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url))) }
catch (error) { if (error.code !== 'ENOENT') throw error }
const production = process.env.NODE_ENV === 'production'
const secret = process.env.JWT_SECRET
if (secret && (secret.length < 32 || /dev-only|replace-with/i.test(secret))) {
  throw new Error('JWT_SECRET must be a random secret of at least 32 characters.')
}
if (production && !secret) throw new Error('JWT_SECRET is required in production.')
if (production && process.env.COOKIE_SECURE !== 'true') {
  throw new Error('Production requires HTTPS and COOKIE_SECURE=true.')
}
if (!secret) console.warn('[auth] Using an ephemeral development secret; sessions expire on restart.')
export const jwtSecret = secret || randomBytes(32).toString('hex')
export const port = Number(process.env.PORT || 3001)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
export const trustedProxies = process.env.TRUSTED_PROXIES?.split(',').map(x => x.trim()).filter(Boolean) || false
