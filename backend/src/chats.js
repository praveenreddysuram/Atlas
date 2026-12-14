import { installWorkspaceRoutes } from './workspace.js'
import { inspectImage, transcribe } from './local-tools.js'
import { relevantFiles } from './documents.js'
import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { aiGateway, aiModel, aiReady, aiProvider, aiStatus } from './ai.js'
export { aiGateway, aiModel, aiReady } from './ai.js'
import { db, consumeAttempt, findUserById } from './store.js'
import { getTokenFromRequest, verifyToken } from './auth.js'

db.exec(`CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS conversations_owner ON conversations(userId, updatedAt);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, conversationId TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('user','assistant')), content TEXT NOT NULL, createdAt TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversationId, id);
  CREATE TABLE IF NOT EXISTS chat_jobs (userId TEXT PRIMARY KEY, jobId TEXT NOT NULL, expiresAt INTEGER NOT NULL);`)

db.exec(`CREATE TABLE IF NOT EXISTS conversation_preferences (
  conversationId TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  pinned INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);`)
db.exec('CREATE TABLE IF NOT EXISTS trash (conversationId TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE)')
const conversationQuery = 'SELECT c.*, COALESCE(p.pinned,0) AS pinned, COALESCE(p.archived,0) AS archived FROM (SELECT * FROM conversations WHERE id NOT IN (SELECT conversationId FROM trash)) c LEFT JOIN conversation_preferences p ON p.conversationId=c.id'
export const chatRouter = Router()
function withAttachments(messages) {
  const files = db.prepare('SELECT id,name,EXISTS(SELECT 1 FROM binary_files WHERE documentId=documents.id) AS downloadOnly FROM documents WHERE conversationId=? AND messageId=?')
  return messages.map(m => m.role === 'user' ? { ...m, attachments: files.all(m.conversationId, m.id) } : {...m,sources:db.prepare('SELECT documentId,name,page,excerpt FROM citations WHERE messageId=?').all(m.id)})
}
function latestFiles(id, includePages = false) {
  const columns = includePages ? 'id,name,pages' : 'id,name'
  return db.prepare('SELECT ' + columns + ' FROM documents WHERE conversationId=? AND messageId=(SELECT max(messageId) FROM documents WHERE conversationId=?)').all(id, id)
}
function historyPage(id, before = Number.MAX_SAFE_INTEGER) {
  const rows = db.prepare('SELECT * FROM messages WHERE conversationId=? AND id<? ORDER BY id DESC LIMIT 51').all(id, before)
  const hasMore = rows.length > 50
  const messages = withAttachments(rows.slice(0, 50).reverse())
  return { messages, nextBefore: hasMore ? messages[0].id : null }
}
const recentHistory = id => db.prepare('SELECT * FROM messages WHERE conversationId=? ORDER BY id DESC LIMIT 200').all(id).reverse()
const owned = (id, userId) => db.prepare(conversationQuery + ' WHERE c.id=? AND c.userId=?').get(id, userId)
function titleContext(prompt, files, sources) {
  if (!files.length) return { input: prompt, fallback: titleFromFirstMessage(prompt) }
  const names = files.map(file => file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim())
  const samples = files.map(file => {
    const opening = JSON.parse(file.pages).find(page => page.trim()) || ''
    return opening.trim().slice(0, 300)
  })
  const input = [
    'Request: ' + prompt.slice(0, 600),
    'File topics: ' + names.join(', ').slice(0, 300),
    'Document text: ' + samples.join('\n'),
    ...sources.slice(0, 2).map(source => source.content.slice(0, 250))
  ].join('\n')
  const heading = samples[0].split(/\r?\n/)[0].replace(/^#+\s*/, '')
  const meaningfulName = names.find(name => !/^(?:file|document|scan|image|notes|untitled|upload|test|sample|img)?\s*\d*$/i.test(name))
  const fallback = (heading.length >= 5 && heading.length <= 48 && !/[.!?]$/.test(heading) ? heading : meaningfulName) || heading || prompt
  return { input, fallback: titleFromFirstMessage(fallback) }
}
function titleFromFirstMessage(message) {
  const firstSentence = message.replace(/\s+/gu, ' ').trim().split(/(?<=[.!?])\s+/u, 1)[0]
  let title = firstSentence
    .replace(/^(?:hello|hi|hey)[,!:]?\s+/iu, '')
    .replace(/^(?:please\s+)?(?:can|could|would)\s+you(?:\s+please)?\s+/iu, '')
    .replace(/^(?:please\s+)?(?:tell me about|tell me|show me(?: about)?|help me|explain(?: to me)?|give me)\s+/iu, '')
    .replace(/^(?:i want to know|i need to know|i would like to know|i'd like to know)\s+/iu, '')
    .replace(/^(?:what (?:is|are)|how (?:do|can) I|why (?:is|are))\s+/iu, '')
    .replace(/^about\s+/iu, '')
    .replace(/[?!.,;:]+$/u, '')
    .trim()
  if (!title) title = firstSentence
  const words = title.split(/\s+/u)
  const truncated = words.length > 7
  title = words.slice(0, 7).join(' ')
  const tooLong = title.length > 45
  if (tooLong) title = title.slice(0, 45).trimEnd()
  if (truncated || tooLong) title = `${title.replace(/[?!.,;:]+$/u, '')}...`
  return title.charAt(0).toLocaleUpperCase() + title.slice(1)
}
function cleanGeneratedTitle(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim().split(/\r?\n/u, 1)[0]
    .replace(/^(?:conversation\s+)?title\s*:\s*/iu, '')
    .replace(/^[`"'“”]+|[`"'“”]+$/gu, '')
    .trim()
    .replace(/^(?:(?:an?|the)\s+)?(?:explanation|summary|overview) of (?:the )?/i, '')
  if (/^(?:what|why|how|can you|please|explain|tell me|here is)\b/i.test(text) ||
      /^(?:(?:the|this|uploaded|attached|file|document|pdf|text|summary|analysis|review|overview|of|report|content|explanation)\s*)+$/i.test(text.slice(0, 80))) return ''
  const words = text.split(/\s+/u)
  const titleWords = []
  for (const word of words) {
    if (titleWords.length === 6 || [...titleWords, word].join(' ').length > 48) break
    titleWords.push(word)
  }
  const title = titleWords.join(' ').replace(/[.!?;:]+$/u, '')
  return title ? title.charAt(0).toLocaleUpperCase() + title.slice(1) : ''
}

chatRouter.use((req, res, next) => {
  const token = getTokenFromRequest(req)
  const payload = token && verifyToken(token)
  if (!payload || !findUserById(payload.sub)) return res.status(401).json({ error: 'Please sign in to use Atlas AI.' })
  req.userId = payload.sub
  next()
})
installWorkspaceRoutes(chatRouter, owned, conversationQuery)
let listening = false
chatRouter.post('/dictate', async (req,res) => {
  const audio = typeof req.body?.audio === 'string' ? Buffer.from(req.body.audio,'base64') : null
  if (!audio?.length || audio.length % 4 || audio.length > 16000*4*30) return res.status(400).json({error:'Record up to 30 seconds.'})
  if (listening) return res.status(429).json({error:'Another recording is being transcribed.'})
  listening = true
  try { res.json({text:await transcribe(audio,req.body.language)}) }
  catch { res.status(503).json({error:'Local dictation unavailable. Run npm run setup:features.'}) }
  finally { listening = false }
})
function personalization(body) {
  return [body.memory,body.assistant].filter(v=>typeof v === 'string' && v.trim()).map(v=>v.slice(0,1500)).join('\n')
}
chatRouter.post('/temporary', async (req,res) => {
  const turns = req.body?.turns
  if (aiProvider() !== 'local' || !Array.isArray(turns) || !turns.length || turns.length > 21 ||
    turns.some((m,i)=>m?.role !== (i%2 ? 'assistant':'user') || typeof m.content !== 'string' || m.content.length > 12000)) return res.status(400).json({error:'Invalid temporary chat.'})
  const controller = new AbortController()
  res.on('close',()=>controller.abort())
  const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(180000)])
  try {
    let answer = ''
    const input = turns.map(({role,content})=>({role,content}))
    while (input.length > 1 && input.reduce((n,m)=>n+m.content.length,0)>12000) input.splice(0,2)
    for await (const part of aiGateway.stream(input,signal,false,personalization({assistant:req.body.assistant}))) {
      if (part.delta) answer += part.delta
    }
    if (!answer) throw new Error()
    res.json({answer})
  } catch { if (!res.destroyed) res.status(503).json({error:'Temporary reply failed. Check the local model.'}) }
})
chatRouter.get('/status', async (req, res) => res.json(await aiStatus()))
chatRouter.get('/', (req, res) => {
  res.json({ conversations: db.prepare(conversationQuery + ' WHERE c.userId=? ORDER BY c.updatedAt DESC, c.id DESC').all(req.userId) })
})
chatRouter.post('/', (req, res) => {
  const id = randomUUID(), now = new Date().toISOString()
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?)').run(id, req.userId, 'New chat', now, now)
  res.status(201).json({ conversation: owned(id, req.userId), messages: [] })
})
chatRouter.get('/:id', (req, res) => {
  const conversation = owned(req.params.id, req.userId)
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' })
  const before = req.query.before === undefined ? Number.MAX_SAFE_INTEGER : Number(req.query.before)
  if (!Number.isSafeInteger(before) || before < 1) return res.status(400).json({ error: 'Invalid message cursor.' })
  res.json({ conversation, activeFiles: latestFiles(conversation.id), ...historyPage(conversation.id, before) })
})
chatRouter.patch('/:id', (req, res) => {
  if (!owned(req.params.id, req.userId)) return res.status(404).json({ error: 'Conversation not found.' })
  const { title, pinned, archived } = req.body || {}
  if (title === undefined && pinned === undefined && archived === undefined) return res.status(400).json({ error: 'Choose a conversation change.' })
  if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.trim().length > 100)) return res.status(400).json({ error: 'Use a title between 1 and 100 characters.' })
  if ([pinned, archived].some(value => value !== undefined && typeof value !== 'boolean')) return res.status(400).json({ error: 'Pin and archive must be true or false.' })
  if (title !== undefined) db.prepare('UPDATE conversations SET title=? WHERE id=? AND userId=?').run(title.trim(), req.params.id, req.userId)
  if (pinned !== undefined || archived !== undefined) {
    const current = owned(req.params.id, req.userId)
    db.prepare('INSERT INTO conversation_preferences VALUES (?,?,?) ON CONFLICT(conversationId) DO UPDATE SET pinned=excluded.pinned, archived=excluded.archived').run(req.params.id, Number(pinned ?? current.pinned), Number(archived ?? current.archived))
  }
  res.json({ conversation: owned(req.params.id, req.userId) })
})
chatRouter.delete('/:id', (req, res) => {
  const result = db.prepare('INSERT OR IGNORE INTO trash SELECT id FROM conversations WHERE id=? AND userId=?').run(req.params.id, req.userId)
  if (!result.changes) return res.status(404).json({ error: 'Conversation not found.' })
  res.json({ message: 'Conversation deleted.' })
})

chatRouter.post('/:id/messages', async (req, res) => {
  const conversation = owned(req.params.id, req.userId)
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' })
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : ''
  if (!content || content.length > 8000) return res.status(400).json({ error: 'Write a message between 1 and 8,000 characters.' })
  const ids = req.body.documentIds ?? []
  if (!Array.isArray(ids) || ids.length > 5 || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Invalid attachments.' })
  const documents = ids.map(id => db.prepare('SELECT * FROM documents WHERE conversationId=? AND id=? AND messageId IS NULL').get(conversation.id, id))
  if (documents.some(doc => !doc)) return res.status(409).json({ error: 'Attachment unavailable. Reopen the chat and try again.' })
  if (!aiReady()) return res.status(503).json({ error: 'Atlas AI is not connected yet. The app owner needs to configure the OpenAI API key.' })
  const attempt = consumeAttempt(`chat:${req.userId}`, 60 * 60 * 1000)
  if (attempt.count > 60) return res.status(429).json({ error: 'You have reached 60 messages this hour. Please try again later.' })
  const jobId = randomUUID()
  const lease = db.prepare(`INSERT INTO chat_jobs VALUES (?,?,?) ON CONFLICT(userId) DO UPDATE SET
    jobId=excluded.jobId, expiresAt=excluded.expiresAt WHERE chat_jobs.expiresAt<?`).run(req.userId, jobId, Date.now() + 240000, Date.now())
  if (!lease.changes) return res.status(409).json({ error: 'A reply is already in progress. Please wait for it to finish.' })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), aiProvider() === 'local' ? 180000 : 95000)
  res.on('close', () => controller.abort())
  const send = event => { if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`) }
  try {
    const messages = recentHistory(conversation.id)
    // Bound context size while retaining the most recent complete turns.
    const recent = []
    let size = content.length
    for (let i = messages.length - 1; i >= 1; i -= 2) {
      const pair = [messages[i - 1], messages[i]]
      const length = pair.reduce((sum, m) => sum + m.content.length, 0)
      if (size + length > (aiProvider() === 'local' ? 12000 : 48000)) break
      recent.unshift(...pair.map(({ role, content }) => ({ role, content })))
      size += length
    }
    if ((documents.length || req.body.selectedIds?.length) && aiProvider() !== 'local') throw new Error('Documents require local mode')
    const files = documents.length || req.body.selectedIds?.length || aiProvider() !== 'local' ? documents : latestFiles(conversation.id, true)
    const picks=req.body.selectedIds || []
    if (!Array.isArray(picks) || picks.length>5) throw new Error('Invalid file selection')
    for(const pick of picks){
      const file=db.prepare('SELECT * FROM documents WHERE conversationId=? AND id=? AND messageId IS NOT NULL').get(conversation.id,pick)
      if (!file) throw new Error('File unavailable')
      if(!files.some(d=>d.id===file.id)) files.push(file)
    }
    const sources = files.length>1 ? (await Promise.all(files.map(async file=>(await relevantFiles([file],content)).slice(0,Math.max(1,Math.floor(6/files.length)))))).flat() : await relevantFiles(files, content)
    const photos = files.map(file => ({file, image: db.prepare('SELECT bytes FROM visual_inputs WHERE documentId=?').get(file.id)})).filter(item => item.image)
    for (const {file,image} of photos) {
      try {
        const description = await inspectImage(image.bytes, content, controller.signal)
        if (description) sources.unshift({name:file.name,content:'Local visual analysis (may be imprecise): '+description})
      } catch {
        if (!sources.length) throw new Error('Vision unavailable')
      }
    }
    const excerpts = sources.map(source => {
      const label = /\.pdf$/i.test(source.name) ? source.name + ', page ' + source.page : source.name
      return '[' + label + ']\n' + source.content
    })
    const question = excerpts.length
      ? 'Uploaded file content:\n' + excerpts.join('\n\n') + '\n\nEnd of uploaded content.\nUser request: ' + content
      : content
    const stream = await aiGateway.stream([...recent, { role: 'user', content: question }], controller.signal, excerpts.length > 0, personalization(req.body))
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    let answer = '', completed = false
    for await (const event of stream) {
      if (controller.signal.aborted) throw new Error('Aborted')
      if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') {
        answer += event.delta
        send({ type: 'delta', text: event.delta })
      }
      if (event.type === 'response.completed') completed = true
      if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) throw new Error('Incomplete provider response')
    }
    if (!completed || !answer.trim() || controller.signal.aborted) throw new Error('No complete response')
    const topic = conversation.title === 'New chat' ? titleContext(content, files, sources) : null
    const title = topic?.fallback || conversation.title
    clearTimeout(timer)
    db.exec('BEGIN IMMEDIATE')
    try {
      if (!owned(conversation.id, req.userId)) throw new Error('Conversation was deleted')
      const now = new Date().toISOString()
      const insert = db.prepare('INSERT INTO messages (conversationId,role,content,createdAt) VALUES (?,?,?,?)')
      const prompt = insert.run(conversation.id, 'user', content, now)
      for (const id of ids) {
        const result = db.prepare('UPDATE documents SET messageId=? WHERE id=? AND conversationId=? AND messageId IS NULL').run(prompt.lastInsertRowid, id, conversation.id)
        if (!result.changes) throw new Error('Attachment changed')
      }
      const reply=insert.run(conversation.id, 'assistant', answer, now)
      for(const source of sources.filter(s=>s.documentId)) db.prepare('INSERT INTO citations VALUES (?,?,?,?,?)').run(reply.lastInsertRowid,source.documentId,source.name,source.page,source.content)
      db.prepare("UPDATE conversations SET title=CASE WHEN title='New chat' THEN ? ELSE title END, updatedAt=? WHERE id=?").run(title, now, conversation.id)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    // The answer is durable before optional title generation begins.
    if (conversation.title === 'New chat' && !controller.signal.aborted) {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
        const generated = cleanGeneratedTitle(await aiGateway.title(topic.input, signal))
        if (generated) db.prepare('UPDATE conversations SET title=? WHERE id=? AND userId=? AND title=?').run(generated, conversation.id, req.userId, title)
      } catch { /* Keep the saved answer and fallback title if title generation fails. */ }
    }
    send({ type: 'done', activeFiles: latestFiles(conversation.id), conversation: owned(conversation.id, req.userId), messages: withAttachments(recentHistory(conversation.id).slice(-2)) })
  } catch (error) {
    const message = aiProvider() === 'local' ? 'The local model could not finish this reply. Check that Atlas Local is running, then try again.'
      : error.status === 429 ? 'The AI service is busy or its quota is exhausted. Please try again later.'
      : error.status === 401 ? 'The AI service credentials need updating. Contact the app owner.'
      : 'The reply could not be completed. Your message has not been saved; please try again.'
    if (!res.destroyed) {
      if (res.headersSent) send({ type: 'error', error: message })
      else res.status(502).json({ error: message })
    }
  } finally {
    clearTimeout(timer)
    db.prepare('DELETE FROM chat_jobs WHERE userId=? AND jobId=?').run(req.userId, jobId)
    res.end()
  }
})
