import AdvancedSettings from './AdvancedSettings.jsx'
import { useEffect, useRef, useState } from 'react'
import { ThemePicker } from '../Theme.jsx'
import { useAuth } from '../AuthContext.jsx'
import { authApi } from '../api.js'

export function usePreferences(userId) {
  const key = `atlas-preferences:${userId || 'guest'}`
  const [preferences, setPreferences] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}')
      return { enterToSend: saved?.enterToSend !== false, textSize: ['standard', 'large'].includes(saved?.textSize) ? saved.textSize : 'standard' }
    } catch { return { enterToSend: true, textSize: 'standard' } }
  })
  function changePreferences(changes) {
    const next = { ...preferences, ...changes }
    setPreferences(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep in-memory preferences if storage is blocked. */ }
  }
  return [preferences, changePreferences]
}

export default function WorkspacePanel({ extras, section, onClose, preferences, changePreferences, status, chats, onRestored, onStatus, busy }) {
  const { user, setUser } = useAuth()
  const dialog = useRef(null)
  const [name, setName] = useState(user?.name || '')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  async function save(event) {
    event.preventDefault(); setSaving(true); setError(''); setFeedback('')
    try {
      const data = await authApi.updateProfile(name.trim())
      setUser(data.user); setFeedback('Profile saved.')
    } catch (e) { setError(e.message) }
    finally { setSaving(false) }
  }
  return <dialog ref={dialog} className="workspace-dialog" aria-labelledby="workspace-dialog-title" onCancel={event => { event.preventDefault(); if (!saving) onClose() }}>
    <header><div><p className="panel-eyebrow">YOUR WORKSPACE</p><h2 id="workspace-dialog-title">{section === 'profile' ? 'Profile details' : 'Settings'}</h2></div><button type="button" disabled={saving} onClick={onClose} aria-label="Close settings">Close</button></header>
    {section === 'profile' ? user ? <form onSubmit={save}>
      <div className="profile-summary"><span className="account-avatar">{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><p>Personal Atlas account</p></div></div>
      <label className="setting-field">Display name<input autoFocus required minLength={2} maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={saving} /></label>
      <dl className="profile-facts"><dt>Email address</dt><dd>{user.email}</dd><dt>Member since</dt><dd>{user.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Not available'}</dd><dt>Conversations</dt><dd>{chats.length} total · {chats.filter(chat => chat.pinned && !chat.archived).length} pinned · {chats.filter(chat => chat.archived).length} archived</dd></dl>
      {error && <p role="alert">{error}</p>}{feedback && <p role="status">{feedback}</p>}
      <button className="send-button" disabled={saving || name.trim() === user.name}>{saving ? 'Saving...' : 'Save profile'}</button>
    </form> : <p>Sign in to view your profile.</p> : <div className="settings-sections">
      <section><h3>Appearance</h3><ThemePicker /><label className="setting-field">Chat text size<select value={preferences.textSize} onChange={event => changePreferences({ textSize: event.target.value })}><option value="standard">Standard</option><option value="large">Large</option></select></label></section>
      {extras}<section><h3>Writing messages</h3><label className="setting-toggle"><input type="checkbox" checked={preferences.enterToSend} onChange={event => changePreferences({ enterToSend: event.target.checked })} /> Enter to send</label><p>{preferences.enterToSend ? 'Enter sends your message. Shift + Enter adds a new line.' : 'Enter adds a new line. Use the Send button to submit.'}</p></section>
      {user && <AdvancedSettings onRestored={onRestored} onStatus={onStatus} busy={busy} />}
      <section><h3>Connection & storage</h3><p>{status?.provider === 'openai' ? 'Replies use OpenAI through your backend.' : 'Replies use the local model on your computer.'}</p><p>{status ? status.configured ? 'AI connection is configured.' : 'AI setup is required.' : 'Connection status is unavailable.'}</p><p>Chat history, pins, archives, and profile details are saved in the app database. Appearance and writing preferences are saved in this browser.</p></section>
    </div>}
  </dialog>
}
