import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, closeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import net from 'node:net'
const root = fileURLToPath(new URL('../', import.meta.url))
const localDir = path.join(root, '.tools/local-ai')
const runtime = path.join(localDir, 'runtime/llama-server.exe')
const model = path.join(localDir, 'models/qwen2.5-1.5b-instruct-q4_k_m.gguf')
const children = []
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    else child.kill()
  }
  process.exitCode = code
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
async function available(port) {
  await new Promise((resolve, reject) => {
    const socket = net.createServer()
    socket.once('error', () => reject(new Error(`Port ${port} is already occupied. Stop the old Atlas process before starting.`)))
    socket.listen(port, '127.0.0.1', () => socket.close(resolve))
  })
}
function launch(name, command, args, cwd, env = {}, quiet = false) {
  const log = quiet ? openSync(path.join(localDir, `${name}.log`), 'a') : null
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true,
    stdio: quiet ? ['ignore', log, log] : 'inherit' })
  if (log !== null) closeSync(log)
  children.push(child)
  child.on('error', error => { console.error(`${name}: ${error.message}`); stop(1) })
  child.on('exit', code => { if (!stopping) { console.error(`${name} stopped (${code}).`); stop(code || 1) } })
}
async function ready(url, seconds = 90) {
  const deadline = Date.now() + seconds * 1000
  while (!stopping && Date.now() < deadline) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1500) })).ok) return } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error(`Startup failed: ${url}. Check .tools/local-ai/model.log.`)
}
try {
  if (!existsSync(runtime) || !existsSync(model)) throw new Error('Local model is missing. Run npm run setup:local first.')
  for (const dir of ['backend/node_modules', 'frontend/node_modules']) if (!existsSync(path.join(root, dir))) throw new Error(`Run npm ci in ${dir.split('/')[0]} first.`)
  for (const port of [11435, 3002, 5174]) await available(port)
  mkdirSync(localDir, { recursive: true })
  console.log('Loading Atlas local model. No cloud API is used.')
  launch('api', process.execPath, ['src/server.js'], path.join(root, 'backend'), {
    ATLAS_MANAGE_MODEL: '1', AI_PROVIDER: 'local', LOCAL_AI_URL: 'http://127.0.0.1:11435/v1', OPENAI_API_KEY: '',
    PORT: '3002', BIND_HOST: '127.0.0.1', NODE_ENV: 'development', COOKIE_SECURE: 'false', APP_ORIGIN: '', TRUSTED_PROXIES: '',
  })
  await ready('http://127.0.0.1:3002/api/health')
  launch('ui', process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5174', '--strictPort'], path.join(root, 'frontend'), { API_PROXY_TARGET: 'http://127.0.0.1:3002' })
  await ready('http://127.0.0.1:5174')
  console.log('Atlas Local is ready: http://127.0.0.1:5174 | Ctrl+C stops Atlas. The model status appears in the app.')
} catch (error) { console.error(error.message); stop(1) }
