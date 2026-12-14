import {FileActions,labels} from '../components/FileActions.jsx'
import { Options, Canvas, summarize } from '../components/Extras.jsx'
import hljs from 'highlight.js/lib/common'
import 'highlight.js/styles/github-dark.css'
import { Studio, useStudio } from '../components/Studio.jsx'
import { Dictate, Listen } from '../components/Voice.jsx'
import { download, fileData } from '../files.js'
import WorkspacePanel, { usePreferences } from '../components/WorkspacePanel.jsx'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuth } from '../AuthContext.jsx'
import { chatApi } from '../api.js'

const starters = [
  ['Write something', 'Find the right words', 'Help me write a thoughtful, professional email. Ask me who it is for and what I want to say.'],
  ['Make a plan', 'Turn ideas into next steps', 'Help me break a big goal into a realistic weekly plan. Ask me about my goal first.'],
  ['Learn a little', 'Make the complex feel simple', 'Teach me something fascinating about the universe in simple language.'],
  ['Build with code', 'Think through a problem', 'Help me solve a coding problem. Ask me about the language and what I am building.'],
]
function CodeBlock({ children }) {
  const pre = useRef(null)
  const source = String(children.props?.children ?? '')
  const language = children.props?.className?.match(/language-([\w+#-]+)/)?.[1]
  const highlighted = source.length > 24000 ? null : language && hljs.getLanguage(language)
    ? hljs.highlight(source, {language,ignoreIllegals:true})
    : hljs.highlightAuto(source,['javascript','python','java','sql','cpp','xml','css','bash','json','typescript'])
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(''), 2500)
    return () => clearTimeout(timer)
  }, [feedback])

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(pre.current.textContent)
      setFeedback('Copied')
    } catch {
      setFeedback('Copy failed. Select the code manually.')
    }
  }

  return <div className="code-block">
    <div className="code-toolbar">
      <span style={{marginRight:"auto"}}>{highlighted?.language || language || "text"}</span><span role="status">{feedback}</span>
      <button type="button" onClick={copyCode}>Copy code</button>
    </div>
    <pre ref={pre}>{highlighted ? <code dangerouslySetInnerHTML={{__html:highlighted.value}} /> : children}</pre>
  </div>
}
const replyComponents = { pre: CodeBlock }
 
function Mark({ small = false }) {
  return <span className={`atlas-mark ${small ? 'small' : ''}`} aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 3 29 27H3L16 3Z"/><path d="m10 23 6-12 6 12M12 20h8"/></svg></span>
}
export default function Chat() {
  const { user, logout, refresh } = useAuth()
  const [chats, setChats] = useState([])
  const [active, setActive] = useState(null)
  const [messages, setMessages] = useState([])
  const [nextBefore, setNextBefore] = useState(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const userId = user?.id
  const [preferences, changePreferences] = usePreferences(userId)
  const [panel, setPanel] = useState(null)
  const [historyView, setHistoryView] = useState('recent')
  const [updatingChat, setUpdatingChat] = useState(null)
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [documents, setDocuments] = useState([])
  const [uploading, setUploading] = useState(false)
  const [editing, setEditing] = useState(null)
  const filePicker = useRef(null)
  const searchBox = useRef(null)
  const documentVersion = useRef(0)
  const studio = useStudio(userId)
  const [canvas,setCanvas]=useState(null)
  const [away,setAway]=useState(false)
  const stylePrompt=[studio.assistant,studio.state.style && studio.state.style!=='Automatic' && 'Use a '+studio.state.style+' response style.',studio.state.language && studio.state.language!=='Automatic' && 'Reply in '+studio.state.language+'.'].filter(Boolean).join(' ')
  const [fileMode,setFileMode]=useState(null)
  const [selectedFiles,setSelectedFiles]=useState([])
  const [undoId,setUndoId]=useState(null)
  const [hit,setHit]=useState(null)
  const words=labels[studio.state.interfaceLanguage]||[]
  const speechLanguage=({Hindi:'hindi',Telugu:'telugu'})[studio.state.interfaceLanguage]
  const [project,setProject] = useState('')
  const [temporary,setTemporary] = useState(false)
  const [draft, setDraft] = useState(()=>studio.state.drafts.new || '')
  useEffect(()=>{
    if (!temporary && !editing && userId && !busy && draft !== (studio.state.drafts[active || 'new'] || '')) studio.saveDraft(active,draft)
  })
  function assign(id,folder=project) {
    if (folder) studio.move(id,folder)
    if (!active && !temporary) studio.saveDraft(null,'')
  }
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [openMenu, setOpenMenu] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [dialogChatId, setDialogChatId] = useState(null)
  const [title, setTitle] = useState('')
  const [copied, setCopied] = useState(null)
  const [signingOut, setSigningOut] = useState(false)
  const requestRef = useRef(null)
  const selection = useRef(0)
  const bottom = useRef(null)
  const scrollArea = useRef(null)
  const followReply = useRef(true)
  const composer = useRef(null)
  const restoreComposerFocus = useRef(false)
  useEffect(() => {
    if (!busy && !panel && restoreComposerFocus.current) {
      restoreComposerFocus.current = false
      composer.current?.focus({ preventScroll: true })
    }
  }, [busy, panel])
  const lastMessage = messages.at(-1)
  const selected = chats.find(c => c.id === active)

  const matchingChats = query.trim() ? searchResults : chats
  const visibleChats = matchingChats.filter(c=>!project || studio.state.folders[c.id]===project).filter(chat => historyView === 'archived' ? chat.archived : !chat.archived && (historyView !== 'pinned' || chat.pinned))
  const pinnedChats = visibleChats.filter(chat => chat.pinned)
  const otherChats = visibleChats.filter(chat => !chat.pinned)
  const chatGroups = historyView === 'recent' && !query.trim()
    ? [['Pinned chats', pinnedChats], ['Recent chats', otherChats.slice(0, 10)]]
    : historyView === 'archived' ? [['Archived chats', visibleChats]] : [['Pinned chats', pinnedChats], ['Chat history', otherChats]]
  useEffect(() => {
    if (!userId || !query.trim()) return
    let alive = true
    const timer = setTimeout(() => {
      setSearching(true)
      chatApi.search(query).then(data => { if (alive) setSearchResults(data.conversations) }).catch(e => { if (alive) setError(e.message) }).finally(() => { if (alive) setSearching(false) })
    }, 250)
    return () => { alive = false; clearTimeout(timer) }
  }, [query, userId, chats])
  useEffect(() => {
    if (!userId) return
    let alive = true
    const timer = setInterval(() => { chatApi.status().then(data => { if (alive) setStatus(data) }).catch(() => { if (alive) setStatus({ provider: 'local', state: 'offline', configured: false }) }) }, 10000)
    return () => { alive = false; clearInterval(timer) }
  }, [userId])
  useEffect(() => {
    function shortcut(event) {
      if (!(event.ctrlKey || event.metaKey) || panel || dialog) return
      if (event.key.toLowerCase() === 'k') { event.preventDefault(); setMobileOpen(true); requestAnimationFrame(() => searchBox.current?.focus()) }
      if (event.key === '/') { event.preventDefault(); composer.current?.focus() }
      if (event.shiftKey && event.key.toLowerCase() === 'o') { event.preventDefault(); newChat() }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  useEffect(() => {
    let alive = true
    const version = ++documentVersion.current
    if (active && userId) chatApi.documents(active).then(data => { if (alive && version === documentVersion.current) setDocuments(data.documents) }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [active, userId])
  async function retryStatus() {
    setStatus(current => ({ ...current, state: 'checking' }))
    try { setStatus(await chatApi.status()) } catch (e) { setStatus({ provider: 'local', state: 'offline', configured: false }); setError(e.message) }
  }
  async function uploadFiles(files) {
    if (temporary || !files.length || busy || uploading || loading || editing || !user || status?.provider !== 'local') return
    if (files.length + documents.length > 5) { setError('Choose up to five files per message.'); return }
    setUploading(true); setError('')
    const errors = []
    let id = active
    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024 || !file.size) { errors.push(file.name + ' must be nonempty and at most 5 MB.'); continue }
        if (!id) {
          const created = await chatApi.create()
          id = created.conversation.id
          assign(id); setActive(id); setChats(current => [created.conversation, ...current])
        }
        try { await chatApi.upload(id, file.name, await fileData(file)) }
        catch (e) { errors.push(file.name + ': ' + e.message) }
      }
      if (id) {
        documentVersion.current++
        setDocuments((await chatApi.documents(id)).documents)
      }
      setError(errors.join(' '))
      composer.current?.focus({ preventScroll: true })
    } catch (e) { setError(e.message) } finally { setUploading(false) }
  }
  async function exportChat(format) {
    try { const data = await chatApi.export(active, format); download(data.content, 'atlas-conversation.' + data.extension) } catch (e) { setError(e.message) }
  }
  function editMessage(message) { if (documents.length) { setError('Send or remove pending attachments before editing.'); return } setEditing(message); setDraft(message.content); composer.current?.focus({ preventScroll: true }) }
  async function updateChat(chat, changes) {
    setUpdatingChat(chat.id); setError(''); setOpenMenu(null)
    try {
      const data = await chatApi.update(chat.id, changes)
      setChats(current => current.map(item => item.id === chat.id ? data.conversation : item))
      if (changes.archived && active === chat.id) newChat()
    } catch (e) { setError(e.message) }
    finally { setUpdatingChat(null) }
  }
  async function loadList() { const data = await chatApi.list(); setChats(data.conversations) }
  useEffect(() => {
    if (!openMenu) return
    function closeMenu(event) {
      if (event.key === 'Escape') setOpenMenu(null)
      if (event.type === 'pointerdown' && !event.target.closest('.chat-history')) setOpenMenu(null)
    }
    document.addEventListener('keydown', closeMenu)
    document.addEventListener('pointerdown', closeMenu)
    return () => {
      document.removeEventListener('keydown', closeMenu)
      document.removeEventListener('pointerdown', closeMenu)
    }
  }, [openMenu])
  useEffect(() => {
    let alive = true
    if (userId) {
      Promise.all([chatApi.list(), chatApi.status()]).then(([list, state]) => {
        if (alive) { setChats(list.conversations); setStatus(state) }
      }).catch(e => { if (alive) setError(e.message) })
    }
    return () => { alive = false; requestRef.current?.abort(); selection.current++ }
  }, [userId])
  useEffect(() => {
    const area = scrollArea.current
    if (area && followReply.current) area.scrollTop = area.scrollHeight
  }, [lastMessage?.id, lastMessage?.content])
  async function selectChat(id, matchId) {
    if (busy || uploading) return
    const version = ++selection.current
    setLoading(true); setError(''); setMobileOpen(false); setOpenMenu(null)
    try {
      const data = await chatApi.get(id)
      if (version !== selection.current) return
      while(matchId && !data.messages.some(m=>m.id===matchId) && data.nextBefore){
        const older=await chatApi.get(id,data.nextBefore)
        if(version!==selection.current)return
        data.messages=[...older.messages,...data.messages];data.nextBefore=older.nextBefore
      }
      setHit(matchId); setSelectedFiles([]); followReply.current = !matchId
      if(matchId) requestAnimationFrame(()=>document.getElementById('atlas-turn-'+matchId)?.scrollIntoView({block:'center'}))
      setEditing(null); setDocuments([]); setActive(id); setMessages(data.messages); setNextBefore(data.nextBefore || null); setTemporary(false); setDraft(studio.state.drafts[id] || '')
    } catch (e) { if (version === selection.current) setError(e.message) }
    finally { if (version === selection.current) setLoading(false) }
  }
  async function loadOlder() {
    const version = selection.current
    setLoadingOlder(true)
    try {
      const data = await chatApi.get(active, nextBefore)
      if (version !== selection.current) return
      setMessages(current => [...data.messages, ...current])
      setNextBefore(data.nextBefore || null)
    } catch (e) { if (version === selection.current) setError(e.message) }
    finally { setLoadingOlder(false) }
  }
  function newChat() {
    if (busy || uploading) return
    setHit(null); setSelectedFiles([]); setEditing(null); setDocuments([]); selection.current++; setLoading(false); setActive(null); setMessages([]); setNextBefore(null); setTemporary(false); setDraft(studio.state.drafts.new || ''); setError(''); setMobileOpen(false); setOpenMenu(null)
    composer.current?.focus({ preventScroll: true })
  }
  async function send(event, replacement = null) {
    event.preventDefault()
    const edit = replacement || editing
    if (edit && documents.length) { setError('Send or remove pending attachments before editing or regenerating an earlier question.'); return }
    const content = (replacement?.content || draft).trim()
    if (!content || busy || uploading || loading || loadingOlder || !user) return
    if (content.length > 8000) { setError('Please keep your message under 8,000 characters.'); return }
    followReply.current = true
    setBusy(true); setError('')
    const started=performance.now()
    let attached = documents
    let previous = messages
    const controller = new AbortController()
    requestRef.current = controller
    let id = active
    try {
      if (temporary) {
        const prompt = {id:crypto.randomUUID(),role:'user',content}
        const turns = [...previous, prompt]
        setDraft('')
        setMessages([...turns,{id:'pending-ai',role:'assistant',content:''}])
        const {answer} = await chatApi.temporary(turns.slice(-21), stylePrompt, controller.signal)
        setMessages([...turns,{id:crypto.randomUUID(),role:'assistant',content:answer}])
        return
      }
      if (edit) {
        const branch = await chatApi.branch(id, edit.id)
        id = branch.conversation.id; const history = await chatApi.get(id); previous = history.messages; attached = branch.documents || []
        assign(id, studio.state.folders[active]); setActive(id); setChats(current => [branch.conversation, ...current]); setEditing(null); setNextBefore(branch.nextBefore || null)
      }
      if (!id) {
        const data = await chatApi.create()
        id = data.conversation.id
        assign(id); setActive(id); setChats(current => [data.conversation, ...current])
      }
      setDraft('')
      setMessages([...previous, { id: 'pending-user', role: 'user', content, attachments: attached }, { id: 'pending-ai', role: 'assistant', content: '' }])
      await chatApi.send(id, content, event => {
        if (event.type === 'delta') setMessages(current => current.map(m => m.id === 'pending-ai' ? { ...m, content: m.content + event.text } : m))
        if (event.type === 'done') {
          studio.update(old=>({runs:[...(old.runs||[]),{ms:Math.round(performance.now()-started),messages:event.messages.length,model:status?.model || 'Atlas local'}].slice(-500)}))
          documentVersion.current++; setDocuments([]); setSelectedFiles([]);
          setMessages([...previous.filter(m => !event.messages.some(n => n.id === m.id)), ...event.messages])
          setChats(current => [event.conversation, ...current.filter(c => c.id !== id)])
        }
      }, controller.signal, attached.map(doc => doc.id), ...(stylePrompt || studio.state.memory || selectedFiles.length ? [{memory:studio.state.memory,assistant:stylePrompt,selectedIds:selectedFiles}] : []))
    } catch (e) {
      setMessages(previous); setDraft(content)
      setError(e.name === 'AbortError' ? 'Reply stopped. Your message is ready to send again.' : e.message)
      if (e.status === 401) refresh()
      // Reconcile a response that may have committed just before disconnection.
      if (id) {
        try { const saved = await chatApi.get(id); setMessages(saved.messages); setNextBefore(saved.nextBefore || null); if (saved.messages.at(-1)?.id !== previous.at(-1)?.id) { setDraft(''); setDocuments([]) } } catch { /* retain the draft */ }
      }
    } finally { restoreComposerFocus.current = true; setBusy(false); requestRef.current = null }
  }
  async function applyDialog(event) {
    event.preventDefault()
    try {
      if (dialog === 'rename') await chatApi.rename(dialogChatId, title)
      else {
        await chatApi.remove(dialogChatId)
        setUndoId(dialogChatId)
        if (dialogChatId === active) newChat()
      }
      setDialog(null); setDialogChatId(null); await loadList()
    } catch (e) { setError(e.message); setDialog(null); setDialogChatId(null) }
  }
  function showDialog(action, chat) {
    setDialogChatId(chat.id)
    if (action === 'rename') setTitle(chat.title)
    setDialog(action)
    setOpenMenu(null)
  }
  async function signOut() {
    setSigningOut(true); setError('')
    try { await logout() } catch (e) { setError(`Sign out failed: ${e.message}`) } finally { setSigningOut(false) }
  }
  async function copy(message) {
    try { await navigator.clipboard.writeText(message.content); setCopied(message.id) }
    catch { setError('Could not copy. You can select the reply and copy it manually.') }
  }
  return <div className={'chat-shell'+(studio.state.collapsed?' sidebar-collapsed':'')} data-pattern={studio.state.background} data-font={studio.state.font} style={{'--pattern-color':studio.state.tint || '#84959a'}} data-text-size={preferences.textSize}>
    {mobileOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <aside className={`chat-sidebar ${mobileOpen ? 'is-open' : ''}`}>
      <Link className="atlas-brand" to="/" onClick={newChat}><Mark small /><span>Atlas<span className="brand-ai">AI</span></span></Link>
      <button className="new-chat" onClick={newChat} disabled={busy || uploading}><span aria-hidden="true">+</span> {words[0]||'New conversation'}</button>
      {user && <div className="studio-links">
        <button onClick={()=>{setPanel('studio');setMobileOpen(false)}}>{words[1]||'Chat tools'}</button><button onClick={()=>setFileMode({kind:'trash'})}>{words[6]||'Trash'}</button>
        {status?.provider === 'local' && <button disabled={busy||uploading} onClick={()=>{newChat();if(!temporary){setTemporary(true);setDraft('')}}}>{temporary?'End temporary':words[5]||'Temporary chat'}</button>}
        {studio.state.projects.length>0 && <select aria-label="Project folder" value={project} onChange={e=>setProject(e.target.value)}><option value="">All projects</option>{studio.state.projects.map(p=><option key={p.name}>{p.name}</option>)}</select>}
      </div>}
      <label className="chat-search"><span className="sr-only">Search conversations</span><input ref={searchBox} placeholder="Search titles and messages" value={query} onChange={e => { setQuery(e.target.value); setSearchResults([]); setSearching(!!e.target.value.trim()) }} /></label>
      <div className="history-filters" role="group" aria-label="Conversation filters">{[['recent', 'Recent'], ['all', 'History'], ['pinned', 'Pinned'], ['archived', 'Archived']].map(([value, label]) => <button type="button" key={value} aria-pressed={historyView === value} onClick={() => { setHistoryView(value); setOpenMenu(null) }}>{words[7+['recent','all','pinned','archived'].indexOf(value)]||label}</button>)}</div>
      {searching && query.trim() && <p className="history-empty" role="status">Searching...</p>}
      <nav className="chat-history" aria-label="Conversations">
        {chatGroups.map(([label, items]) => items.length > 0 && <Fragment key={label}><h2 className="history-label">{label}<span>{items.length}</span></h2>{items.map(c => <div key={c.id} className={`conversation-item${openMenu === c.id ? ' menu-open' : ''}`}>
          <button className={`conversation-select${active === c.id ? ' selected' : ''}`} onClick={() => selectChat(c.id,c.matchId)} disabled={busy} title={c.title}>
            <span className="conversation-title">{c.title}{c.snippet && <small className="search-snippet">{c.snippet}</small>}</span>{!!c.pinned && <span className="pin-indicator" aria-label="Pinned">◆</span>}
          </button>
          <div className="conversation-actions">
            <button className="conversation-menu-trigger" type="button" aria-label={`Actions for ${c.title}`} aria-haspopup="menu" aria-expanded={openMenu === c.id} disabled={busy || loading || !!updatingChat} onClick={() => setOpenMenu(current => current === c.id ? null : c.id)}>
              <svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="8" cy="3" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="8" cy="13" r="1" /></svg>
            </button>
            {openMenu === c.id && <div className="conversation-menu" role="menu" aria-label={`Actions for ${c.title}`}>
              <button type="button" role="menuitem" onClick={() => updateChat(c, { pinned: !c.pinned })}>{c.pinned ? 'Unpin chat' : 'Pin chat'}</button>
              <button type="button" role="menuitem" onClick={() => updateChat(c, { archived: !c.archived })}>{c.archived ? 'Restore chat' : 'Archive chat'}</button>
              <button type="button" role="menuitem" onClick={() => showDialog('rename', c)}>Rename</button>
              <button type="button" role="menuitem" onClick={() => showDialog('delete', c)}>Delete</button>
            </div>}
          </div>
        </div>)}</Fragment>)}
        {!chats.length && <p className="history-empty">A little space for your next big idea. Your conversations will live here.</p>}
        {chats.length > 0 && !visibleChats.length && <p className="history-empty">{query ? 'No matching conversations.' : historyView === 'archived' ? 'Archived chats appear here. Restore one whenever you need it.' : historyView === 'pinned' ? 'Pin a chat from its Actions menu to keep it close.' : 'No conversations here yet.'}</p>}
        {historyView === 'recent' && !query && otherChats.length > 10 && <button className="history-more" onClick={() => setHistoryView('all')}>View all chat history</button>}
      </nav>
      <div className="workspace-tools"><button type="button" onClick={() => { setPanel('settings'); setMobileOpen(false) }}>{words[2]||'Settings'}</button>{user && <button type="button" onClick={() => { setPanel('profile'); setMobileOpen(false) }}>{words[3]||'Profile details'}</button>}</div>
      <div className="sidebar-note"><span>Made for your curious side.</span><p>Write, explore, and work things out with Atlas.</p></div>
      <div className="account-area"><span className="account-avatar">{user?.name?.slice(0, 1).toUpperCase() || 'A'}</span><div><strong>{user?.name || 'Your workspace'}</strong><small>{user ? 'Personal account' : 'Sign in to save your chats'}</small></div></div>
      {user ? <button className="signout-button" disabled={busy || signingOut} onClick={signOut}>{signingOut ? 'Signing out...' : 'Sign out'}</button> : <Link className="sidebar-signin" to="/signin">Sign in to Atlas</Link>}
    </aside>
    <main className="chat-main">
      <header className="chat-topbar"><div className="topbar-left"><button className="collapse-nav" aria-label="Toggle sidebar" onClick={()=>studio.update({collapsed:!studio.state.collapsed})}>☰</button><button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>Menu</button><span className="workspace-label">Personal workspace</span><span className="topbar-divider">/</span><strong>{temporary ? 'Temporary chat' : selected?.title || 'New conversation'}</strong></div>
        <div className="chat-actions">{active && <button onClick={async()=>{try{const value=await summarize(active);setCanvas({id:active,value:studio.state.canvases?.[active + ":summary"] ?? value,source:"summary"})}catch(e){setError(e.message)}}}>Summary</button>}{active && <select aria-label="Export conversation" value="" onChange={e => exportChat(e.target.value)}><option value="" disabled>Export chat</option><option value="markdown">Markdown (.md)</option><option value="text">Text (.txt)</option></select>}{user && <button className="model-status" onClick={retryStatus} title="Click to retry connection">{status?.state || (status?.configured ? 'ready' : 'checking')} · Retry</button>}</div>
      </header>
      <div className="chat-scroll" ref={scrollArea} onScroll={e => {
        const area = e.currentTarget
        setAway(area.scrollHeight-area.clientHeight-area.scrollTop>80)
        followReply.current = area.scrollHeight - area.clientHeight - area.scrollTop <= 80
      }}>
        {loading ? <div className="chat-loading" role="status">Opening conversation...</div> : messages.length === 0 ? <section className="chat-welcome">
          <div className="welcome-kicker"><span /> YOUR EVERYDAY THINKING PARTNER</div>
          <Mark />
          <h1>{user ? `Welcome, ${user.name}` : 'A little curiosity.'}<br/><span>{user ? 'What shall we explore?' : 'A world of possibilities.'}</span></h1>
          <p>A blank page, a big question, or an idea taking shape.<br/>Start anywhere. Atlas will help you find your way.</p>
          <div className="starter-grid">{starters.map(([label, detail, prompt], i) => <button key={label} onClick={() => { setDraft(prompt); composer.current?.focus({ preventScroll: true }) }}><span className={`starter-symbol symbol-${i}`} aria-hidden="true">{['Aa', '+', '?', '</>'][i]}</span><strong>{label}</strong><span>{detail}</span></button>)}</div>
        </section> : <section className="message-list" aria-label="Chat messages">
          {nextBefore && <button type="button" disabled={busy || loadingOlder} onClick={loadOlder}>{loadingOlder ? 'Loading...' : 'Load earlier messages'}</button>}
          {messages.map((m, index) => <article id={'atlas-turn-'+m.id} style={hit===m.id?{outline:'2px solid var(--accent)'}:undefined} key={m.id} className={`chat-message ${m.role}`}><div className="message-author">{m.role === 'assistant' ? <Mark small /> : <span className="user-message-avatar">{user?.name?.slice(0, 1)}</span>}<strong>{m.role === 'assistant' ? 'Atlas AI' : 'You'}</strong></div>{!!m.attachments?.length && <div className="document-list" aria-label="Attached files">{m.attachments.map(file => <span key={file.id}>{file.downloadOnly ? <a href={'/api/chats/' + active + '/documents/' + file.id + '/download'} download>{file.name} (Download only)</a> : file.name}</span>)}</div>}<div className="message-content">{m.content ? <Markdown components={m.role === 'assistant' ? replyComponents : undefined} remarkPlugins={[remarkGfm]}>{m.content}</Markdown> : <span className="thinking" role="status">Thinking<span>...</span></span>}</div>{typeof m.id === 'number' && m.role === 'user' && <button className="copy-reply" disabled={busy || uploading} onClick={() => editMessage(m)}>Edit question</button>}{typeof m.id === 'number' && m.role === 'assistant' && messages[index - 1]?.role === 'user' && <button className="copy-reply" disabled={busy || uploading} onClick={e => send(e, messages[index - 1])}>Regenerate reply</button>}{m.role === 'assistant' && m.content && m.id !== 'pending-ai' && <button className="copy-reply" onClick={() => copy(m)}>{copied === m.id ? 'Copied' : 'Copy reply'}</button>}{m.sources?.length>0 && <details className="reply-sources"><summary>Sources ({m.sources.length})</summary>{m.sources.map((ref,i)=><button key={i} onClick={()=>setFileMode({...ref,kind:'preview'})}>{ref.name} · page {ref.page}</button>)}</details>}{active && m.role==='assistant' && typeof m.id==='number' && <>
            <button className="copy-reply" onClick={()=>setCanvas({id:active,value:studio.state.canvases?.[active + ":" + m.id] ?? m.content, source:m.id})}>Open canvas</button>
            {['Helpful','Unhelpful'].map(v=><button key={v} className="copy-reply" aria-pressed={studio.state.votes?.[m.id]===v} onClick={()=>studio.update(old=>({votes:{...old.votes,[m.id]:old.votes?.[m.id]===v?'':v}}))}>{v}</button>)}</>}
            {m.role==='assistant' && m.content && m.id!=='pending-ai' && <Listen text={m.content} fail={setError}/>}</article>)}
        </section>}
        <div ref={bottom} />
      </div>
      <div className="composer-area">{away && <button onClick={()=>{followReply.current=true;scrollArea.current.scrollTop=scrollArea.current.scrollHeight;setAway(false)}}>↓ Latest reply</button>}
        {error && <div className="chat-error" role="alert"><span>{error}</span><button aria-label="Dismiss message" onClick={() => setError('')}>Dismiss</button></div>}
        {user && status?.configured === false && <div className="connection-notice">Atlas AI is ready for setup. {status.provider === 'local' ? 'Start Atlas Local on this computer, then refresh this page.' : 'Ask the app owner to connect OpenAI to enable replies.'}</div>}
        {studio.storageError && <p role="alert">Browser storage unavailable. Drafts and tools may not persist.</p>}
        {temporary && <div className="connection-notice">Temporary chat · Text only. Leaving clears messages. Memory and drafts are off.</div>}
        {undoId && <div className="connection-notice">Moved to Trash. <button onClick={async()=>{try{await chatApi.undo(undoId);setUndoId(null);await loadList()}catch(e){setError(e.message)}}}>Undo</button></div>}
        {selectedFiles.length>0&&<small>{selectedFiles.length} earlier files selected</small>}
        {editing && <div className="connection-notice">Editing creates a new branch and keeps the original chat. <button onClick={() => { setEditing(null); setDraft('') }}>Cancel edit</button></div>}
        {!busy && <div className="document-list">{documents.map(doc => <span key={doc.id}>{doc.name}{!!doc.downloadOnly && ' (Download only)'}<button aria-label={'Remove ' + doc.name} disabled={busy || uploading} onClick={async () => { try { await chatApi.removeDocument(active, doc.id); setDocuments(current => current.filter(item => item.id !== doc.id)) } catch (e) { setError(e.message) } }}>×</button></span>)}</div>}
        <form className="composer" onSubmit={send} onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault()
          uploadFiles(Array.from(e.dataTransfer.files))
        }}>
          <label className="sr-only" htmlFor="chat-message">Message Atlas AI</label>
          <textarea id="chat-message" ref={composer} rows="2" maxLength={8000} placeholder={words[11]||'Ask Atlas anything...'} value={draft} disabled={busy} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (preferences.enterToSend && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
          <div className="composer-bottom"><span className="composer-model">
            {user && !temporary && !editing && status?.provider === 'local' && <>
              <input hidden multiple ref={filePicker} aria-label="Attach document" type="file" onChange={e => {
                uploadFiles(Array.from(e.target.files))
                e.target.value = ''
              }} />
              <button type="button" className="attach-button" aria-label="Add files" title="Add files or drop them here (up to 5 files, 5 MB each)" disabled={busy || uploading || loading || documents.length >= 5} onClick={() => active ? setFileMode({kind:'files'}) : filePicker.current.click()}>+</button>
              {uploading && <span role="status">Reading files…</span>}
            </>}{user && <Dictate language={speechLanguage} key={String(temporary)+active} disabled={busy || uploading} append={words=>setDraft(old=>(old+' '+words).trim().slice(0,8000))} fail={setError}/>}
            <span className="model-spark" aria-hidden="true">*</span> {studio.state.chosen || 'Atlas AI'} <span className="model-provider">{status?.provider === 'openai' ? 'with OpenAI' : 'on your computer'}</span></span>{busy ? <button type="button" className="send-button stop" onClick={() => requestRef.current?.abort()}>{words[12]||'Stop'}</button> : user ? <button className="send-button" disabled={!draft.trim() || uploading || loading || loadingOlder || status?.configured === false}>{words[4]||'Send'}</button> : <Link className="send-button" to="/signin">Sign in to chat</Link>}</div>
        </form>
        <p className="composer-footnote">Atlas can make mistakes. Check important information.<span>{preferences.enterToSend ? 'Enter to send · Shift + Enter for a new line' : 'Enter for a new line · Click Send to submit'}</span></p>
      </div>
    </main>
    {canvas && canvas.id===active && <Canvas key={canvas.id+":"+canvas.source} initial={canvas.value} close={()=>setCanvas(null)} save={value=>studio.update(old=>({canvases:{...old.canvases,[active + ":" + canvas.source]:value}}))}/>}
    {fileMode && <FileActions mode={fileMode} close={()=>setFileMode(null)} selected={selectedFiles} pick={setSelectedFiles} upload={()=>{setFileMode(null);filePicker.current.click()}} active={active} restored={loadList} fail={setError}/>}
    {panel === 'studio' && <Studio openChat={selectChat} busy={busy || uploading} studio={studio} close={()=>setPanel(null)} insert={setDraft} active={active} project={project} chooseProject={setProject} draft={draft} chats={chats} temporary={temporary}/>}
    {panel && panel!=='studio' && <WorkspacePanel extras={<Options studio={studio} chats={chats}/>} section={panel} onClose={() => setPanel(null)} preferences={preferences} changePreferences={changePreferences} status={status} chats={chats} onRestored={loadList} onStatus={setStatus} busy={busy || uploading} />}
    {dialog && <div className="dialog-backdrop"><form className="chat-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onSubmit={applyDialog} onKeyDown={e => {
      if (e.key === 'Escape') setDialog(null)
      if (e.key === 'Tab') {
        const focusable = e.currentTarget.querySelectorAll('input, button')
        const first = focusable[0], last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }}><h2 id="dialog-title">{dialog === 'rename' ? 'Rename conversation' : 'Delete conversation?'}</h2>{dialog === 'rename' ? <label>Conversation name<input autoFocus value={title} onChange={e => setTitle(e.target.value)} maxLength={100} required /></label> : <p>Move this conversation and its files to Trash? You can restore it later.</p>}<div><button autoFocus={dialog === 'delete'} type="button" onClick={() => { setDialog(null); setDialogChatId(null) }}>Cancel</button><button className="send-button" type="submit">{dialog === 'rename' ? 'Save' : 'Delete'}</button></div></form></div>}
  </div>
}

