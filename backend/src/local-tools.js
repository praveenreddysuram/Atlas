import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import path from 'node:path'
const root = fileURLToPath(new URL('../../.tools/local-ai/', import.meta.url))
const features = path.join(root, 'features')
const models = new Map()
async function pipeline(task, name) {
  const key = task + name
  if (!models.has(key)) models.set(key, (async () => {
    const { env, pipeline } = await import('@huggingface/transformers')
    env.allowRemoteModels = false
    env.localModelPath = features + path.sep
    return pipeline(task, 'Xenova/' + name, { dtype: 'q8', local_files_only: true, session_options: { intraOpNumThreads: 2 } })
  })().catch(error => { models.delete(key); throw error }))
  return models.get(key)
}
export async function transcribe(bytes, language) {
  const multilingual = ['telugu','hindi'].includes(language)
  const asr = await pipeline('automatic-speech-recognition', multilingual?'whisper-tiny':'whisper-tiny.en')
  const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  const result = await asr(samples, { max_new_tokens: 160, ...(multilingual?{language,task:'transcribe'}:{}) })
  return result.text.trim()
}
export async function semanticRank(chunks, question) {
  const encoder = await pipeline('feature-extraction', 'all-MiniLM-L6-v2')
  const options = { pooling: 'mean', normalize: true }
  const [query] = (await encoder([question.slice(0, 800)], options)).tolist()
  for (let start = 0; start < chunks.length; start += 8) {
    const batch = chunks.slice(start, start + 8)
    const vectors = (await encoder(batch.map(c => c.content), options)).tolist()
    batch.forEach((c,i) => { c.similarity = vectors[i].reduce((sum,n,j) => sum + n * query[j], 0) })
  }
  return chunks.sort((a,b) => (b.similarity + Math.min(b.score,4)*0.06) - (a.similarity + Math.min(a.score,4)*0.06))
}
export async function inspectImage(bytes, question, signal) {
  const dir = await mkdtemp(path.join(features, 'inspect-'))
  const file = path.join(dir, 'input.png')
  const base = path.join(features,'ggml-org','SmolVLM-256M-Instruct-GGUF')
  const model = 'SmolVLM-256M-Instruct-Q8_0.gguf'
  try {
    await writeFile(file, bytes)
    const { stdout } = await promisify(execFile)(path.join(root,'runtime','llama-mtmd-cli.exe'), [
      '-m',path.join(base,model),'--mmproj',path.join(base,'mmproj-'+model),'--image',file,
      '-p','Describe the visible evidence and answer briefly: '+question.slice(0,600),'-n','128','-t','4','--temp','0'
    ], { windowsHide:true, timeout:60000, signal, maxBuffer:2000000 })
    return stdout.trim().slice(-1400)
  } finally { await unlink(file).catch(()=>{}); await rmdir(dir).catch(()=>{}) }
}
