import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : fileURLToPath(new URL('../data/users.json', import.meta.url))

export class DuplicateEmailError extends Error {
  constructor() {
    super('An account with that email already exists.')
    this.name = 'DuplicateEmailError'
  }
}

let writeChain = Promise.resolve()

async function readStore() {
  let raw
  try {
    raw = await readFile(DATA_FILE, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { users: [] }
    throw error
  }
  if (!raw.trim()) return { users: [] }

  try {
    const parsed = JSON.parse(raw)
    return { users: Array.isArray(parsed.users) ? parsed.users : [] }
  } catch (error) {
    throw new Error(`Could not read user store: ${error.message}`)
  }
}

async function writeStore(store) {
  await mkdir(path.dirname(DATA_FILE), { recursive: true })
  const tempFile = `${DATA_FILE}.${randomUUID()}.tmp`
  await writeFile(tempFile, JSON.stringify(store, null, 2), 'utf8')
  await rename(tempFile, DATA_FILE)
}

function serializeWrite(task) {
  const result = writeChain.then(task, task)
  writeChain = result.catch(() => {})
  return result
}

export async function findUserByEmail(email) {
  const store = await readStore()
  return store.users.find((user) => user.email.toLowerCase() === email.toLowerCase()) || null
}

export async function findUserById(id) {
  const store = await readStore()
  return store.users.find((user) => user.id === id) || null
}

export async function createUser({ name, email, passwordHash }) {
  return serializeWrite(async () => {
    const store = await readStore()

    if (store.users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
      throw new DuplicateEmailError()
    }

    const user = {
      id: randomUUID(),
      name,
      email,
      passwordHash,
      createdAt: new Date().toISOString(),
    }

    store.users.push(user)
    await writeStore(store)
    return user
  })
}

export function publicUser(user) {
  if (!user) return null

  const { id, name, email, createdAt } = user
  return { id, name, email, createdAt }
}
