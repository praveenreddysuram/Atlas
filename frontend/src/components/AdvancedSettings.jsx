import { useEffect, useState } from 'react'
import { chatApi } from '../api.js'
import { download } from '../files.js'
export default function AdvancedSettings({ onRestored, onStatus, busy }) {
  const [catalog, setCatalog] = useState(null)
  const [model, setModel] = useState('')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [backup, setBackup] = useState(null)
  useEffect(() => {
    let alive = true
    chatApi.models().then(data => { if (alive) { setCatalog(data); setModel(data.selected || data.models[0]?.id || '') } }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])
  async function run(action) {
    setWorking(true); setError(''); setNotice('')
    try { await action() } catch (e) { setError(e.message) } finally { setWorking(false) }
  }
  return <>
    <section><h3>Local model</h3><p>Switch between installed GGUF models. Smaller files generally run faster; larger models need more memory. This changes the model for everyone using this local app.</p>
      {catalog && <><p>Computer memory: {catalog.memoryGB} GB. {catalog.failure}</p><label className="setting-field">Installed model<select value={model} disabled={!catalog.managed || working || busy} onChange={e => setModel(e.target.value)}>{catalog.models.map(m => <option key={m.id} value={m.id}>{m.name} ({m.sizeGB} GB; ~{m.suggestedRamGB} GB RAM)</option>)}</select></label>
      <button disabled={!catalog.managed || !model || working || busy} onClick={() => run(async () => { const status = await chatApi.selectModel(model); onStatus(status); setNotice('Model starting. Watch the status badge for readiness.') })}>Load selected model</button>
      <p>{catalog.managed ? 'Add compatible GGUF files to .tools/local-ai/models, then reopen Settings. No automatic downloads.' : 'Model switching requires the local app launcher: npm start.'}</p></>}
    </section>
    <section><h3>Backup & restore</h3><p>Download your chats, pins, archives, and extracted documents. Download-only files, passwords and sessions are excluded. Restore adds new copies and keeps existing chats.</p>
      <button disabled={working || busy} onClick={() => run(async () => { const data = await chatApi.backup(); download(JSON.stringify(data, null, 2), 'atlas-backup.json', 'application/json'); setNotice('Backup downloaded.') })}>Download backup</button>
      <label className="setting-field">Choose Atlas backup (up to 10 MB)<input type="file" accept=".json,application/json" disabled={working || busy} onChange={e => { const file = e.target.files[0]; setBackup(null); if (!file) return; run(async () => { if (file.size > 10 * 1024 * 1024) throw new Error('Backup must be under 10 MB.'); const data = JSON.parse(await file.text()); if (data.format !== 'atlas-backup' || data.version !== 1 || !Array.isArray(data.conversations)) throw new Error('Choose a valid Atlas backup.'); setBackup(data) }) }} /></label>
      {backup && <><p>Ready to add {backup.conversations.length} conversations. Repeated restores create additional copies.</p><button disabled={working || busy} onClick={() => run(async () => { const result = await chatApi.restore(backup); setBackup(null); await onRestored(); setNotice(`Restored ${result.restored} conversations.`) })}>Restore as new conversations</button></>}
    </section>
    <section><h3>Keyboard shortcuts</h3><p>Ctrl/Command + Shift + O: new chat<br />Ctrl/Command + K: search history<br />Ctrl/Command + /: focus message box<br />Escape: close dialogs</p></section>
    {working && <p role="status">Working...</p>}{notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </>
}
