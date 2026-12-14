import { spawn } from 'node:child_process'
import { readdirSync, statSync, realpathSync, existsSync, readFileSync, writeFileSync, openSync, closeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
const root = fileURLToPath(new URL('../../.tools/local-ai/', import.meta.url))
const directory = path.join(root, 'models')
const preference = path.join(root, 'selected-model.json')
let child = null, selected = '', switching = false, failure = '', startedAt = 0
export const managed = () => process.env.ATLAS_MANAGE_MODEL === '1' && (process.env.AI_PROVIDER || 'local') === 'local'
export function models() {
  if (!existsSync(directory)) return []
  const base = realpathSync(directory)
  return readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile() && /\.gguf$/i.test(entry.name)).flatMap(entry => {
    const file = path.join(directory, entry.name)
    if (path.dirname(realpathSync(file)) !== base) return []
    const bytes = statSync(file).size
    return [{ id: entry.name, name: entry.name.replace(/\.gguf$/i, ''), sizeGB: +(bytes / 1024 ** 3).toFixed(2), suggestedRamGB: Math.ceil(bytes / 1024 ** 3 * 1.5 + 3) }]
  })
}
export function modelInfo() { return { managed: managed(), selected, switching, failure, starting: !!child && Date.now() - startedAt < 120000, models: models(), memoryGB: Math.round(os.totalmem() / 1024 ** 3) } }
export async function switchModel(id) {
  if (!managed()) throw new Error('Start Atlas with npm start to enable model switching.')
  if (switching) throw new Error('A model is already loading.')
  const entry = models().find(model => model.id === id)
  if (!entry) throw new Error('Choose an installed GGUF model.')
  switching = true; failure = ''
  try {
    if (child) {
      const previous = child; child = null
      await new Promise(resolve => { previous.once('exit', resolve); previous.kill() })
    }
    selected = id; startedAt = Date.now()
    const log = openSync(path.join(root, 'model.log'), 'a')
    child = spawn(path.join(root, 'runtime/llama-server.exe'), ['-m', path.join(directory, id), '--alias', 'atlas-local', '--host', '127.0.0.1', '--port', '11435', '-c', '16384', '-t', '4', '-np', '1', '--no-webui'], { windowsHide: true, stdio: ['ignore', log, log] })
    closeSync(log)
    const current = child
    current.on('error', error => { failure = error.message; if (child === current) child = null })
    current.on('exit', () => { if (child === current) { child = null; failure = 'Model stopped. Retry or choose a smaller model.' } })
    writeFileSync(preference, JSON.stringify({ id }))
  } finally { switching = false }
}
export async function startModel() {
  if (!managed()) return
  let id
  try { id = JSON.parse(readFileSync(preference, 'utf8')).id } catch { /* default */ }
  const available = models()
  id = available.find(model => model.id === id)?.id || available.find(model => model.id.includes('qwen2.5-1.5b'))?.id || available[0]?.id
  if (id) await switchModel(id)
  else failure = 'No installed model. Run npm run setup:local.'
}
export function stopModel() { if (child) { child.kill(); child = null } }
process.on('exit', stopModel)
