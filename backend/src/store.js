import './config.js'
import { randomUUID } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync, backup } from 'node:sqlite'

const databaseFile = path.resolve(process.env.DATABASE_FILE || fileURLToPath(new URL('../data/auth.sqlite', import.meta.url)))
mkdirSync(path.dirname(databaseFile), { recursive: true })
export const db = new DatabaseSync(databaseFile)
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE, passwordHash TEXT NOT NULL, createdAt TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), expiresAt INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, count INTEGER NOT NULL, resetAt INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);`)

// Import once, transactionally. Never modify or delete the original JSON file.
const legacyFile = path.resolve(process.env.DATA_FILE || fileURLToPath(new URL('../data/users.json', import.meta.url)))
if (existsSync(legacyFile) && !db.prepare('SELECT 1 FROM migrations WHERE name=?').get('legacy-json')) {
  const legacy = JSON.parse(readFileSync(legacyFile, 'utf8'))
  if (!legacy || !Array.isArray(legacy.users) || legacy.users.some(u =>
    !u || ['id', 'name', 'email', 'passwordHash', 'createdAt'].some(k => typeof u[k] !== 'string' || !u[k]))) {
    throw new Error('Invalid legacy user store. Restore a valid backup before starting.')
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    if (!db.prepare('SELECT 1 FROM migrations WHERE name=?').get('legacy-json')) {
    const insert = db.prepare('INSERT INTO users VALUES (?,?,?,?,?)')
    for (const u of legacy.users) insert.run(u.id, u.name, u.email.trim().toLowerCase(), u.passwordHash, u.createdAt)
    db.prepare('INSERT INTO migrations VALUES (?)').run('legacy-json')
    }
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
}
export class DuplicateEmailError extends Error {
  constructor() { super('An account with that email already exists.'); this.name = 'DuplicateEmailError' }
}
export function findUserByEmail(email) { return db.prepare('SELECT * FROM users WHERE email=?').get(email) || null }
export function findUserById(id) { return db.prepare('SELECT * FROM users WHERE id=?').get(id) || null }
export function createUser({ name, email, passwordHash }) {
  const user = { id: randomUUID(), name, email, passwordHash, createdAt: new Date().toISOString() }
  try { db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(user.id, name, email, passwordHash, user.createdAt) }
  catch (error) { if (findUserByEmail(email)) throw new DuplicateEmailError(); throw error }
  return user
}
export function publicUser(user) {
  if (!user) return null
  const { id, name, email, createdAt } = user
  return { id, name, email, createdAt }
}
export function createSession(userId, seconds) {
  const id = randomUUID()
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(id, userId, Date.now() + seconds * 1000)
  return id
}
export function sessionExists(id, userId) {
  return !!db.prepare('SELECT 1 FROM sessions WHERE id=? AND userId=? AND expiresAt>?').get(id, userId, Date.now())
}
export function revokeSession(id) { db.prepare('DELETE FROM sessions WHERE id=?').run(id) }
export function consumeAttempt(ip, windowMs) {
  const now = Date.now()
  return db.prepare(`INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET
    count=CASE WHEN resetAt<=? THEN 1 ELSE count+1 END,
    resetAt=CASE WHEN resetAt<=? THEN excluded.resetAt ELSE resetAt END RETURNING count,resetAt`).get(ip, now + windowMs, now, now)
}
const cleanup = setInterval(() => {
  db.prepare('DELETE FROM attempts WHERE resetAt<=?').run(Date.now())
  db.prepare('DELETE FROM sessions WHERE expiresAt<=?').run(Date.now())
}, 60000)
cleanup.unref()
export function backupStore(destination) { return backup(db, destination) }
