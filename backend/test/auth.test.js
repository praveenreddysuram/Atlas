import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const dir = mkdtempSync(path.join(tmpdir(), 'auth-test-'))
process.env.DATABASE_FILE = path.join(dir, 'auth.sqlite')
process.env.DATA_FILE = path.join(dir, 'users.json')
process.env.JWT_SECRET = 'test-secret-012345678901234567890123456789'
process.env.COOKIE_SECURE = 'false'
process.env.NODE_ENV = 'test'
process.env.PORT = '0'
process.env.AI_PROVIDER = 'openai'
process.env.TRUSTED_PROXIES = ''
process.env.APP_ORIGIN = ''
const { server } = await import('../src/server.js')
const { db, backupStore } = await import('../src/store.js')
if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const user = { name: 'Test User', email: 'test@example.com', password: 'correct-password', confirmPassword: 'correct-password' }
async function request(route, body, cookie, extraHeaders = {}) {
  return fetch(base + '/api/auth/' + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
}
after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); rmSync(dir, { recursive: true, force: true }) })
test('registration, duplicate protection, login, restoration and revoked session', async () => {
  let r = await request('register', user)
  assert.equal(r.status, 201)
  const cookie = r.headers.get('set-cookie').split(';')[0]
  assert.match(r.headers.get('set-cookie'), /HttpOnly/)
  assert.doesNotMatch(r.headers.get('set-cookie'), /Max-Age/)
  assert.equal((await r.json()).user.passwordHash, undefined)
  assert.equal((await request('me', undefined, cookie)).status, 200)
  assert.equal((await request('register', { ...user, email: 'TEST@example.com' })).status, 409)
  assert.equal((await request('login', { email: user.email, password: 'wrong' })).status, 401)
  assert.equal((await request('logout', {}, cookie)).status, 200)
  assert.equal((await request('me', undefined, cookie)).status, 401)
  r = await request('login', { email: user.email, password: user.password, remember: true })
  assert.equal(r.status, 200)
  assert.match(r.headers.get('set-cookie'), /Max-Age=604800/)
  const persistentCookie = r.headers.get('set-cookie').split(';')[0]
  db.prepare('UPDATE sessions SET expiresAt=0').run()
  assert.equal((await request('me', undefined, persistentCookie)).status, 401)
})
test('rejects overlong UTF-8 passwords, malformed JSON and oversized bodies', async () => {
  for (const password of ['x'.repeat(73), '\u00e9'.repeat(37)]) {
    assert.equal((await request('register', { ...user, password, confirmPassword: password })).status, 400)
    assert.equal((await request('login', { email: user.email, password })).status, 400)
  }
  assert.equal((await request('login', '{')).status, 400)
  assert.equal((await request('login', { email: 'x'.repeat(21000) })).status, 413)
  assert.equal((await request('login', 'null')).status, 400)
  assert.equal((await request('login', {}, undefined, { Origin: 'https://untrusted.example' })).status, 403)
})
test('forwarded headers cannot evade rate limiting; window expires', async () => {
  db.exec('DELETE FROM attempts')
  for (let i = 0; i < 30; i++) assert.equal((await request('login', {}, undefined, { 'X-Forwarded-For': `198.51.100.${i}` })).status, 400)
  const r = await request('login', {}, undefined, { 'X-Forwarded-For': '203.0.113.1' })
  assert.equal(r.status, 429)
  assert.ok(Number(r.headers.get('retry-after')) > 0)
  db.exec('UPDATE attempts SET resetAt=0')
  assert.equal((await request('login', {})).status, 400)
})
test('database backups preserve accounts', async () => {
  const destination = path.join(dir, 'backup.sqlite')
  await backupStore(destination)
  const { DatabaseSync } = await import('node:sqlite')
  const copy = new DatabaseSync(destination)
  assert.equal(copy.prepare('SELECT count(*) AS count FROM users').get().count, 1)
  copy.close()
})
test('production refuses missing or placeholder secrets and insecure cookies', () => {
  for (const settings of [{ JWT_SECRET: '' }, { JWT_SECRET: 'replace-with-a-long-random-string' }, { COOKIE_SECURE: 'false' }]) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import './src/config.js'"], {
      env: { ...process.env, NODE_ENV: 'production', COOKIE_SECURE: 'true', ...settings }, encoding: 'utf8',
    })
    assert.notEqual(r.status, 0)
  }
})
test('invalid legacy data is rejected without silently replacing it', () => {
  const legacyFile = path.join(dir, 'broken.json')
  writeFileSync(legacyFile, '{"users":{}}')
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import './src/store.js'"], {
    env: { ...process.env, DATA_FILE: legacyFile, DATABASE_FILE: path.join(dir, 'bad.sqlite') }, encoding: 'utf8',
  })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /Invalid legacy user store/)
})

test('legacy migration retains IDs and imports only once', () => {
  const legacyFile = path.join(dir, 'valid.json')
  const databaseFile = path.join(dir, 'migrated.sqlite')
  writeFileSync(legacyFile, JSON.stringify({ users: [{ id: 'legacy-id', name: 'Legacy', email: 'LEGACY@example.com', passwordHash: 'legacy-hash', createdAt: '2020-01-01' }] }))
  for (let i = 0; i < 2; i++) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import {findUserByEmail, db} from './src/store.js'; if(findUserByEmail('legacy@example.com')?.id !== 'legacy-id') process.exit(1); db.close()"], {
      env: { ...process.env, DATA_FILE: legacyFile, DATABASE_FILE: databaseFile }, encoding: 'utf8',
    })
    assert.equal(r.status, 0, r.stderr)
  }
})

test('Atlas conversations enforce ownership, stream replies, and preserve atomic history', async () => {
  db.exec('DELETE FROM attempts')
  const login = await request('login', { email: user.email, password: user.password })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const call = (route, method = 'GET', body, auth = cookie) => fetch(base + '/api/chats' + route, {
    method, headers: { 'Content-Type': 'application/json', ...(auth ? { Cookie: auth } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  assert.equal((await call('', 'GET', undefined, '')).status, 401)
  const created = await call('', 'POST', {})
  assert.equal(created.status, 201)
  const { conversation } = await created.json()
  const id = conversation.id
  const other = await request('register', { ...user, email: 'other@example.com' })
  const otherCookie = other.headers.get('set-cookie').split(';')[0]
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    assert.equal((await call('/' + id, method, method === 'PATCH' ? { title: 'Hijack' } : undefined, otherCookie)).status, 404)
  }
  assert.equal((await call('/' + id + '/messages', 'POST', { content: 'Hi' }, otherCookie)).status, 404)
  delete process.env.OPENAI_API_KEY
  assert.equal((await call('/' + id + '/messages', 'POST', { content: 'Hi' })).status, 503)
  assert.equal((await call('/' + id + '/messages', 'POST', { content: '' })).status, 400)
  process.env.OPENAI_API_KEY = 'offline-test-key'
  const { aiGateway } = await import('../src/chats.js')
  const original = aiGateway.stream
  const originalTitle = aiGateway.title
  let received
  let titleMessage
  aiGateway.stream = async input => {
    received = input
    return (async function* () {
      yield { type: 'response.output_text.delta', delta: 'Hello from Atlas.' }
      yield { type: 'response.completed' }
    })()
  }
  aiGateway.title = async message => {
    titleMessage = message
    return 'Java Programming Language'
  }
  try {
    const firstQuestion = 'What is Java?'
    const response = await call('/' + id + '/messages', 'POST', { content: firstQuestion })
    assert.equal(response.status, 200)
    const stream = await response.text()
    assert.match(stream, /"type":"delta"/)
    assert.match(stream, /"type":"done"/)
    assert.deepEqual(received, [{ role: 'user', content: firstQuestion }])
    assert.equal(titleMessage, firstQuestion)
    const saved = await (await call('/' + id)).json()
    assert.equal(saved.messages.length, 2)
    assert.equal(saved.conversation.title, 'Java Programming Language')

    let savedBeforeTitle = false
    aiGateway.title = async () => {
      savedBeforeTitle = db.prepare('SELECT count(*) AS n FROM messages').get().n === 4
      throw new DOMException('Title request timed out', 'TimeoutError')
    }
    const fallbackConversation = await (await call('', 'POST', {})).json()
    const fallbackResponse = await call(`/${fallbackConversation.conversation.id}/messages`, 'POST', { content: 'Tell me about Python and IoT' })
    assert.equal(fallbackResponse.status, 200)
    await fallbackResponse.text()
    assert.equal(savedBeforeTitle, true, 'Answer must be committed before title generation')
    const fallbackSaved = await (await call(`/${fallbackConversation.conversation.id}`)).json()
    assert.equal(fallbackSaved.conversation.title, 'Python and IoT')

    aiGateway.stream = async () => { throw new Error('offline failure') }
    assert.equal((await call('/' + id + '/messages', 'POST', { content: 'Fail' })).status, 502)
    assert.equal((await (await call('/' + id)).json()).messages.length, 2)
    assert.equal(db.prepare('SELECT count(*) AS n FROM chat_jobs').get().n, 0)
    assert.equal((await call('/' + id, 'PATCH', { title: 'My Atlas chat' })).status, 200)
    assert.equal((await call('/' + id, 'DELETE')).status, 200)
    assert.equal((await call('/'+id)).status,404)
    assert.equal((await call('/'+id+'/undo','POST',{},otherCookie)).status,404)
    assert.equal((await call('/'+id+'/undo','POST',{})).status,200)
    assert.ok((await (await call('/'+id)).json()).messages.length)
    const paged = (await (await call('', 'POST', {})).json()).conversation.id
    const insert = db.prepare('INSERT INTO messages (conversationId,role,content,createdAt) VALUES (?,?,?,?)')
    for (let i = 0; i < 120; i++) insert.run(paged, i % 2 ? 'assistant' : 'user', `Message ${i}`, new Date().toISOString())
    const latest = await (await call('/' + paged)).json()
    assert.equal(latest.messages.length, 50)
    assert.equal(latest.messages[0].content, 'Message 70')
    const older = await (await call('/' + paged + '?before=' + latest.nextBefore)).json()
    assert.equal(older.messages.at(-1).content, 'Message 69')
    const oldest = await (await call('/' + paged + '?before=' + older.nextBefore)).json()
    assert.equal(oldest.messages.length, 20)
    assert.equal(oldest.nextBefore, null)
    assert.equal((await call('/' + paged + '?before=bad')).status, 400)
    assert.equal((await call('/' + paged + '?before=10', 'GET', undefined, otherCookie)).status, 404)
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT * FROM messages WHERE conversationId=? AND id<? ORDER BY id DESC LIMIT 51').all(paged, 999999)
    assert.match(JSON.stringify(plan), /messages_conversation/)

  } finally { aiGateway.stream = original; aiGateway.title = originalTitle; delete process.env.OPENAI_API_KEY }
})

test('profile edits and conversation flags are persistent, validated, and owner scoped', async () => {
  db.exec('DELETE FROM attempts')
  const login = await request('login', { email: user.email, password: user.password })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const otherLogin = await request('login', { email: 'other@example.com', password: user.password })
  const otherCookie = otherLogin.headers.get('set-cookie').split(';')[0]
  const call = (route, method, body, auth = cookie) => fetch(base + '/api' + route, {
    method, headers: { 'Content-Type': 'application/json', Cookie: auth }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const created = await (await call('/chats', 'POST', {})).json()
  const route = '/chats/' + created.conversation.id
  assert.equal((await call(route, 'PATCH', { pinned: true }, otherCookie)).status, 404)
  assert.equal((await call(route, 'PATCH', { archived: true }, '')).status, 401)
  assert.equal((await call(route, 'PATCH', { pinned: 'true' })).status, 400)
  assert.equal((await call(route, 'PATCH', { title: 'Should not change', archived: 1 })).status, 400)
  assert.equal((await call(route, 'PATCH', { pinned: true, archived: true })).status, 200)
  const saved = await (await call(route, 'GET')).json()
  assert.equal(saved.conversation.pinned, 1)
  assert.equal(saved.conversation.archived, 1)
  assert.equal(saved.conversation.title, 'New chat')
  const list = await (await call('/chats', 'GET')).json()
  assert.equal(list.conversations.find(c => c.id === created.conversation.id).pinned, 1)
  await call(route, 'PATCH', { archived: false })
  assert.equal((await (await call(route, 'GET')).json()).conversation.pinned, 1)
  assert.equal((await call('/auth/me', 'PATCH', { name: 'A' })).status, 400)
  assert.equal((await call('/auth/me', 'PATCH', { name: 'Updated name' }, '')).status, 401)
  const profile = await (await call('/auth/me', 'PATCH', { name: 'Updated name' })).json()
  assert.equal(profile.user.name, 'Updated name')
  assert.equal(profile.user.passwordHash, undefined)
  assert.equal((await (await request('me', undefined, cookie)).json()).user.name, 'Updated name')
  assert.equal((await (await request('me', undefined, otherCookie)).json()).user.name, user.name)
  await call(route, 'DELETE')
  assert.equal((await call(route+'/undo','POST',{})).status,200)
  assert.equal((await (await call(route,'GET')).json()).conversation.pinned,1)
})

test('workspace branches, exports, content search, local documents and additive restore', async () => {
  db.exec('DELETE FROM attempts')
  const login = await request('login', { email: user.email, password: user.password })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const other = await request('login', { email: 'other@example.com', password: user.password })
  const otherCookie = other.headers.get('set-cookie').split(';')[0]
  const call = (route, method = 'GET', body, auth = cookie) => fetch(base + '/api/chats' + route, {
    method, headers: { 'Content-Type': 'application/json', Cookie: auth }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const { conversation } = await (await call('', 'POST', {})).json()
  const id = conversation.id, now = new Date().toISOString()
  const insert = db.prepare('INSERT INTO messages (conversationId,role,content,createdAt) VALUES (?,?,?,?)')
  for (let i = 0; i < 30; i++) { insert.run(id, 'user', 'Question ' + i, now); insert.run(id, 'assistant', i === 0 ? 'Unique nebula discovery' : 'Answer ' + i, now) }
  const original = db.prepare('SELECT * FROM messages WHERE conversationId=? ORDER BY id').all(id)
  const search = await (await call('/search?q=nebula')).json()
  assert.equal(search.conversations[0].id, id)
  assert.match(search.conversations[0].snippet, /nebula/)
  assert.equal((await (await call('/search?q=nebula', 'GET', undefined, otherCookie)).json()).conversations.length, 0)
  const exported = await (await call('/' + id + '/export?format=text')).json()
  assert.match(exported.content, /Unique nebula/)
  assert.match(exported.content, /Answer 29/)
  assert.equal(exported.extension, 'txt')
  assert.equal((await call('/' + id + '/export', 'GET', undefined, otherCookie)).status, 404)
  const branched = await (await call('/' + id + '/branch', 'POST', { messageId: original[2].id })).json()
  assert.equal(branched.messages.length, 2)
  assert.equal(branched.prompt, 'Question 1')
  assert.equal(db.prepare('SELECT count(*) n FROM messages WHERE conversationId=?').get(id).n, 60)
  assert.equal((await call('/' + id + '/branch', 'POST', { messageId: original[2].id }, otherCookie)).status, 404)
  const provider = process.env.AI_PROVIDER
  const { aiGateway } = await import('../src/ai.js')
  const stream = aiGateway.stream
  try {
    process.env.AI_PROVIDER = 'local'
    const binary = Buffer.from([0, 255, 42, 9])
    const path = '/' + id + '/documents'
    const stored = await (await call(path, 'POST', { name: 'sample.bin', data: binary.toString('base64') })).json()
    assert.equal(stored.document.downloadOnly, true)
    const download = path + '/' + stored.document.id + '/download'
    assert.equal((await call(download, 'GET', undefined, otherCookie)).status, 404)
    assert.deepEqual(Buffer.from(await (await call(download)).arrayBuffer()), binary)
    await call(path + '/' + stored.document.id, 'DELETE')
    assert.equal((await call(download)).status, 404)
    const upload = await call('/' + id + '/documents', 'POST', { name: 'notes.txt', data: Buffer.from('The nebula launch code is SILVER42.').toString('base64') })
    assert.equal(upload.status, 201, await upload.clone().text())
    assert.equal((await call('/' + id + '/documents', 'GET', undefined, otherCookie)).status, 404)
    assert.equal((await call('/' + id + '/documents', 'POST', { name: 'bad.pdf', data: Buffer.from('bad').toString('base64') })).status, 400)
    const pdf = '%PDF-1.4\n1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj\n2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj\n3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources <</Font <</F1 4 0 R>>>> /Contents 5 0 R>> endobj\n4 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica>> endobj\n5 0 obj <</Length 51>> stream\nBT /F1 12 Tf 10 200 Td (Atlas PDF sample) Tj ET\nendstream endobj\ntrailer <</Root 1 0 R>>\n%%EOF'
    const pdfUpload = await call('/' + id + '/documents', 'POST', { name: 'sample.pdf', data: Buffer.from(pdf).toString('base64') })
    assert.equal(pdfUpload.status, 201, await pdfUpload.clone().text())
    const documentIds = [(await upload.json()).document.id, (await pdfUpload.json()).document.id]
    aiGateway.stream = async () => { throw new Error('Simulated connection failure') }
    assert.equal((await call('/' + id + '/messages', 'POST', { content: 'Try again', documentIds })).status, 502)
    assert.equal((await (await call('/' + id + '/documents')).json()).documents.length, 2)
    let context
    aiGateway.stream = async input => { context = input; return (async function* () { yield { type: 'response.output_text.delta', delta: 'SILVER42 [notes.txt, page 1]' }; yield { type: 'response.completed' } })() }
    await call('/' + id, 'PATCH', { title: 'Documents' })
    await (await call('/' + id + '/messages', 'POST', { content: 'What is the nebula launch code?', documentIds })).text()
    assert.ok(context.some(m => m.content.includes('SILVER42')))
    const history = await (await call('/' + id)).json()
    const question = history.messages.at(-2)
    assert.deepEqual(question.attachments.map(d => d.name).sort(), ['notes.txt', 'sample.pdf'])
    assert.equal((await (await call('/' + id + '/documents')).json()).documents.length, 0)
    await (await call('/' + id + '/messages', 'POST', { content: 'What is the reference code again?' })).text()
    assert.equal(history.activeFiles.length, 2)
    assert.match(context.at(-1).content, /\[notes\.txt\][\s\S]*SILVER42[\s\S]*What is the reference code again\?$/)
    const reopened = await (await call('/' + id)).json()
    assert.deepEqual(reopened.activeFiles, history.activeFiles)
    assert.deepEqual(reopened.messages.at(-2).attachments, [])
    assert.equal((await call('/' + id + '/messages', 'POST', { content: 'Repeat', documentIds })).status, 409)
    const backup = await (await call('/backup')).json()
    assert.equal(backup.format, 'atlas-backup')
    assert.ok(!JSON.stringify(backup).includes('passwordHash'))
    const subset = { ...backup, conversations: backup.conversations.filter(c => c.title === 'Documents') }
    const before = db.prepare('SELECT count(*) n FROM conversations').get().n
    const invalid = structuredClone(subset); invalid.conversations[0].messages[0].role = 'system'
    assert.equal((await call('/restore', 'POST', invalid)).status, 400)
    assert.equal(db.prepare('SELECT count(*) n FROM conversations').get().n, before)
    assert.equal((await call('/restore', 'POST', subset)).status, 200)
    assert.equal(db.prepare('SELECT count(*) n FROM conversations').get().n, before + 1)
    assert.equal(db.prepare('SELECT count(*) n FROM messages WHERE conversationId=?').get(id).n, 64)
    const catalog = await (await call('/models')).json()
    assert.ok(Array.isArray(catalog.models))
    assert.equal((await call('/models/select', 'POST', { id: '../../outside.gguf' })).status, 400)
  } finally { process.env.AI_PROVIDER = provider; aiGateway.stream = stream }
})
