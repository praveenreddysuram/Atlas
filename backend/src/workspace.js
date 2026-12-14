import { randomUUID } from 'node:crypto'
import { db } from './store.js'
import { extractDocument } from './documents.js'
import { modelInfo, switchModel } from './models.js'
import { aiProvider, aiStatus } from './ai.js'
const extracting = new Set()
export function installWorkspaceRoutes(router, owned, conversationQuery) {
  db.exec(`CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, conversationId TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, name TEXT NOT NULL, pages TEXT NOT NULL, createdAt TEXT NOT NULL);`)
  if (!db.prepare('PRAGMA table_info(documents)').all().some(column => column.name === 'messageId')) {
    db.exec('ALTER TABLE documents ADD COLUMN messageId INTEGER REFERENCES messages(id) ON DELETE CASCADE')
  }
  db.exec('CREATE TABLE IF NOT EXISTS visual_inputs (documentId TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, bytes BLOB NOT NULL)')
  db.exec('CREATE INDEX IF NOT EXISTS document_prompt ON documents(conversationId,messageId)')
  db.exec('CREATE TABLE IF NOT EXISTS binary_files (documentId TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, bytes BLOB NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS originals (documentId TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, bytes BLOB NOT NULL); CREATE TABLE IF NOT EXISTS citations (messageId INTEGER REFERENCES messages(id) ON DELETE CASCADE,documentId TEXT REFERENCES documents(id) ON DELETE CASCADE,name TEXT,page INTEGER,excerpt TEXT)')
  router.get('/trash', (req,res)=>res.json({chats:db.prepare('SELECT id,title FROM conversations JOIN trash ON conversationId=id WHERE userId=?').all(req.userId)}))
  router.post('/:id/undo',(req,res)=>{
    const row=db.prepare('DELETE FROM trash WHERE conversationId IN (SELECT id FROM conversations WHERE id=? AND userId=?)').run(req.params.id,req.userId)
    res.status(row.changes?200:404).json({restored:!!row.changes})
  })
  router.get('/:id/pdf/:file',(req,res)=>{
    const row=owned(req.params.id,req.userId) && db.prepare('SELECT name,bytes FROM documents JOIN originals ON documentId=documents.id WHERE conversationId=? AND documents.id=?').get(req.params.id,req.params.file)
    if(!row || !/\.pdf$/i.test(row.name))return res.sendStatus(404)
    res.type('application/pdf').send(Buffer.from(row.bytes))
  })
  router.get('/:id/library',(req,res)=>{
    if(!owned(req.params.id,req.userId)) return res.sendStatus(404)
    res.json({files:db.prepare('SELECT id,name FROM documents WHERE conversationId=? AND messageId IS NOT NULL AND pages<>?').all(req.params.id,'[]')})
  })
  router.get('/:id/preview/:file',(req,res)=>{
    const doc=owned(req.params.id,req.userId) && db.prepare('SELECT name,pages FROM documents WHERE conversationId=? AND id=?').get(req.params.id,req.params.file)
    if(!doc)return res.sendStatus(404)
    res.json({name:doc.name,pages:JSON.parse(doc.pages),pdf: /\.pdf$/i.test(doc.name) && !!db.prepare('SELECT 1 FROM originals WHERE documentId=?').get(req.params.file)})
  })
  const pending = id => db.prepare('SELECT id,name,EXISTS(SELECT 1 FROM binary_files WHERE documentId=documents.id) AS downloadOnly FROM documents WHERE conversationId=? AND messageId IS NULL').all(id)
  const messageIds = id => db.prepare('SELECT id FROM messages WHERE conversationId=? ORDER BY id').all(id).map(row => row.id)
  const allMessages = id => db.prepare('SELECT role,content,createdAt FROM messages WHERE conversationId=? ORDER BY id').all(id)
  const docs = id => db.prepare('SELECT * FROM documents WHERE conversationId=?').all(id)
  function storedBytes(id){
    for(const kind of ['originals','visual_inputs','binary_files']){
      const row=db.prepare('SELECT bytes FROM '+kind+' WHERE documentId=?').get(id)
      if(row)return {kind,base64:Buffer.from(row.bytes).toString('base64')}
    }
    return {}
  }
  const working = () => db.prepare('SELECT 1 FROM chat_jobs WHERE expiresAt>?').get(Date.now())
  router.get('/project-files', (req,res) => {
    const files = db.prepare('SELECT d.id,d.name,d.conversationId,c.title FROM documents d JOIN conversations c ON d.conversationId=c.id WHERE c.userId=? AND c.id NOT IN (SELECT conversationId FROM trash) ORDER BY d.createdAt DESC').all(req.userId)
    res.json({files})
  })
  router.get('/models', (req, res) => res.json(modelInfo()))
  router.post('/models/select', async (req, res) => {
    if (working()) return res.status(409).json({ error: 'Wait for active replies before switching models.' })
    try { await switchModel(req.body?.id); res.json(await aiStatus()) }
    catch (error) { res.status(400).json({ error: error.message }) }
  })
  router.get('/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : ''
    if (!q) return res.json({ conversations: [] })
    const matches = db.prepare(conversationQuery + ` WHERE c.userId=? AND (instr(lower(c.title),lower(?))>0 OR EXISTS (SELECT 1 FROM messages m WHERE m.conversationId=c.id AND instr(lower(m.content),lower(?))>0)) ORDER BY c.updatedAt DESC LIMIT 100`).all(req.userId, q, q)
    res.json({ conversations: matches.map(c => {
      const match = db.prepare('SELECT id,content FROM messages WHERE conversationId=? AND instr(lower(content),lower(?))>0 ORDER BY id DESC LIMIT 1').get(c.id, q)
      const index = match?.content.toLowerCase().indexOf(q.toLowerCase()) || 0
      return { ...c, matchId:match?.id, snippet: match ? match.content.slice(Math.max(0, index - 40), index + 160) : '' }
    }) })
  })
  router.get('/backup', (req, res) => {
    const conversations = db.prepare('SELECT c.*,p.pinned,p.archived,t.conversationId AS trashed FROM conversations c LEFT JOIN conversation_preferences p ON p.conversationId=c.id LEFT JOIN trash t ON t.conversationId=c.id WHERE c.userId=? ORDER BY c.createdAt').all(req.userId)
    res.json({ format: 'atlas-backup', version: 1, createdAt: new Date().toISOString(), conversations: conversations.map(c => ({ originalId:c.id, oldMessages:messageIds(c.id), trashed:!!c.trashed, title: c.title, pinned: !!c.pinned, archived: !!c.archived, messages: allMessages(c.id), documents: docs(c.id).map(d => ({ ...storedBytes(d.id), oldId:d.id, citations:db.prepare('SELECT messageId,page,excerpt FROM citations WHERE documentId=?').all(d.id), name: d.name, messageIndex: d.messageId == null ? null : messageIds(c.id).indexOf(d.messageId), pages: JSON.parse(d.pages) })) })) })
  })
  router.post('/restore', (req, res) => {
    const backup = req.body
    const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
    if (backup?.format !== 'atlas-backup' || backup.version !== 1 || !Array.isArray(backup.conversations) || backup.conversations.length > 1000) return res.status(400).json({ error: 'Choose an Atlas version 1 backup with at most 1,000 conversations.' })
    for (const c of backup.conversations) {
      if (!c || !text(c.title, 100) || typeof c.pinned !== 'boolean' || typeof c.archived !== 'boolean' || !Array.isArray(c.messages) || c.messages.length > 10000 || c.messages.length % 2 !== 0 || c.messages.some((m, i) => !m || m.role !== (i % 2 ? 'assistant' : 'user') || !text(m.content, 200000)) || !Array.isArray(c.documents) || c.documents.some(d => !d || (d.messageIndex != null && (!Number.isInteger(d.messageIndex) || c.messages[d.messageIndex]?.role !== 'user')) || !text(d.name, 200) || !Array.isArray(d.pages) || (!d.pages.length && !d.base64) || (d.base64 != null && (typeof d.base64!=='string' || d.base64.length>7000000 || !['originals','visual_inputs','binary_files'].includes(d.kind))) || d.pages.length > 100 || d.pages.some(p => typeof p !== 'string') || d.pages.join('').length > 500000)) return res.status(400).json({ error: 'Backup content is invalid. Nothing was restored.' })
    }
    const now = new Date().toISOString()
    const conversationIds={}, restoredMessages={}
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const c of backup.conversations) {
        const id = randomUUID()
        db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?)').run(id, req.userId, c.title, now, now)
        db.prepare('INSERT INTO conversation_preferences VALUES (?,?,?)').run(id, Number(c.pinned), Number(c.archived))
        for (const m of c.messages) db.prepare('INSERT INTO messages (conversationId,role,content,createdAt) VALUES (?,?,?,?)').run(id, m.role, m.content, now)
        const ids = messageIds(id)
        conversationIds[c.originalId]=id
        if(c.trashed)db.prepare('INSERT INTO trash VALUES (?)').run(id)
        const mapped=new Map((Array.isArray(c.oldMessages)?c.oldMessages:[]).map((old,i)=>[old,ids[i]]))
        Object.assign(restoredMessages,Object.fromEntries(mapped))
        for(const d of c.documents){
          const file=randomUUID()
          db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)').run(file,id,d.name,JSON.stringify(d.pages),now,ids[d.messageIndex]??null)
          if(d.base64)db.prepare('INSERT INTO '+d.kind+' VALUES (?,?)').run(file,Buffer.from(d.base64,'base64'))
          for(const ref of Array.isArray(d.citations)?d.citations:[])if(mapped.has(ref.messageId)&&typeof ref.excerpt==='string'&&Number.isInteger(ref.page))db.prepare('INSERT INTO citations VALUES (?,?,?,?,?)').run(mapped.get(ref.messageId),file,d.name,ref.page,ref.excerpt)
        }
      }
      db.exec('COMMIT'); res.json({ restored: backup.conversations.length, conversationIds, restoredMessages })
    } catch (error) { db.exec('ROLLBACK'); throw error }
  })
  router.get('/:id/export', (req, res) => {
    const c = owned(req.params.id, req.userId)
    if (!c) return res.status(404).json({ error: 'Conversation not found.' })
    const markdown = req.query.format !== 'text'
    const content = `${markdown ? '# ' : ''}${c.title}\n\n` + allMessages(c.id).map(m => `${markdown ? '## ' : ''}${m.role === 'user' ? 'You' : 'Atlas AI'}\n\n${m.content}`).join('\n\n')
    res.json({ content, extension: markdown ? 'md' : 'txt' })
  })
  router.post('/:id/branch', (req, res) => {
    const c = owned(req.params.id, req.userId)
    const target = c && db.prepare("SELECT * FROM messages WHERE conversationId=? AND id=? AND role='user'").get(c.id, Number(req.body?.messageId) || 0)
    if (!target) return res.status(404).json({ error: 'Original question not found.' })
    const id = randomUUID(), now = new Date().toISOString()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?)').run(id, req.userId, (c.title + ' (branch)').slice(0, 100), now, now)
      db.prepare('INSERT INTO messages (conversationId,role,content,createdAt) SELECT ?,role,content,createdAt FROM messages WHERE conversationId=? AND id<? ORDER BY id').run(id, c.id, target.id)
      const original = messageIds(c.id), copied = messageIds(id)
      for (const d of docs(c.id)) {
        if (d.messageId == null || d.messageId > target.id) continue
        const mapped = d.messageId === target.id ? null : copied[original.indexOf(d.messageId)]
        const copyId = randomUUID()
        db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)').run(copyId, id, d.name, d.pages, now, mapped)
        db.prepare('INSERT INTO originals SELECT ?,bytes FROM originals WHERE documentId=?').run(copyId,d.id)
        db.prepare('INSERT INTO visual_inputs SELECT ?,bytes FROM visual_inputs WHERE documentId=?').run(copyId,d.id)
        db.prepare('INSERT INTO binary_files SELECT ?,bytes FROM binary_files WHERE documentId=?').run(copyId, d.id)
      }
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    const rows = db.prepare('SELECT * FROM messages WHERE conversationId=? ORDER BY id DESC LIMIT 51').all(id)
    const messages = rows.slice(0, 50).reverse()
    res.status(201).json({ conversation: owned(id, req.userId), messages, nextBefore: rows.length > 50 ? messages[0].id : null, documents: pending(id), prompt: target.content })
  })
  router.get('/:id/documents', (req, res) => {
    if (!owned(req.params.id, req.userId)) return res.status(404).json({ error: 'Conversation not found.' })
    res.json({ documents: pending(req.params.id) })
  })
  router.post('/:id/documents', async (req, res) => {
    if (!owned(req.params.id, req.userId)) return res.status(404).json({ error: 'Conversation not found.' })
    if (aiProvider() !== 'local') return res.status(400).json({ error: 'Document questions are available in local mode only.' })
    const { name, data } = req.body || {}
    if (typeof name !== 'string' || name.length > 200 || !name.trim() || /[\x00-\x1f/\\]/.test(name) || typeof data !== 'string' || data.length > 7 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || Buffer.byteLength(data, 'base64') > 5 * 1024 * 1024) return res.status(400).json({ error: 'Choose a file up to 5 MB.' })
    if (pending(req.params.id).length >= 5) return res.status(400).json({ error: 'Each prompt supports five documents.' })
    if (extracting.has(req.userId) || extracting.size >= 2) return res.status(429).json({ error: 'Document processing is busy. Try again shortly.' })
    extracting.add(req.userId)
    try {
      const pages = await extractDocument(name, data)
      if (!owned(req.params.id, req.userId) || pending(req.params.id).length >= 5) return res.status(409).json({ error: 'Conversation changed. Try again.' })
      const id = randomUUID()
      db.prepare('INSERT INTO documents (id,conversationId,name,pages,createdAt) VALUES (?,?,?,?,?)').run(id, req.params.id, name, JSON.stringify(pages), new Date().toISOString())
      if (pages.length && !/\.(png|jpe?g)$/i.test(name)) db.prepare('INSERT INTO originals VALUES (?,?)').run(id,Buffer.from(data,'base64'))
      if (/\.(png|jpe?g)$/i.test(name)) db.prepare('INSERT INTO visual_inputs VALUES (?,?)').run(id, Buffer.from(data,'base64'))
      else if (!pages.length) db.prepare('INSERT INTO binary_files VALUES (?,?)').run(id, Buffer.from(data, 'base64'))
      res.status(201).json({ document: { id, name, downloadOnly: !pages.length && !/\.(png|jpe?g)$/i.test(name) } })
    } catch (error) { res.status(400).json({ error: error.message }) } finally { extracting.delete(req.userId) }
  })
  router.get('/:id/documents/:documentId/download', (req, res) => {
    const file = owned(req.params.id, req.userId) && db.prepare('SELECT name,bytes FROM documents JOIN binary_files ON documentId=documents.id WHERE conversationId=? AND documents.id=?').get(req.params.id, req.params.documentId)
    if (!file) return res.status(404).json({ error: 'File not found.' })
    res.attachment(file.name).type('application/octet-stream').send(Buffer.from(file.bytes))
  })
  router.delete('/:id/documents/:documentId', (req, res) => {
    if (!owned(req.params.id, req.userId)) return res.status(404).json({ error: 'Conversation not found.' })
    db.prepare('DELETE FROM documents WHERE id=? AND conversationId=? AND messageId IS NULL').run(req.params.documentId, req.params.id)
    res.json({ message: 'Document removed.' })
  })
}
