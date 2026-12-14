import { semanticRank } from './local-tools.js'
import { Worker } from 'node:worker_threads'
export function extractDocument(name, data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./extract-worker.js', import.meta.url), { workerData: { name, data }, resourceLimits: { maxOldGenerationSizeMb: 256 } })
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Document processing timed out. Try a smaller file.')) }, 120000)
    worker.once('message', result => { clearTimeout(timer); worker.terminate(); result.error ? reject(new Error(result.error)) : resolve(result.pages) })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
    worker.once('exit', code => { clearTimeout(timer); if (code) reject(new Error('Document processing stopped. Try a smaller file.')) })
  })
}
export function retrieve(documents, question, all = false) {
  const common = new Set('the and for from that what when where which who why how can could would you tell about this these document file pdf please does are was with its'.split(' '))
  const terms = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].filter(term => !common.has(term))
  const chunks = documents.flatMap(doc => JSON.parse(doc.pages).flatMap((text, page) => {
    const result = []
    for (let start = 0; start < text.length; start += 1000) {
      const content = text.slice(start, start + 1200)
      const lower = content.toLowerCase()
      result.push({ documentId:doc.id, content, name: doc.name, page: page + 1, score: terms.reduce((sum, term) => sum + (lower.includes(term) ? 1 : 0), 0) })
    }
    return result
  }))
  if (all) return chunks
  // Sample across the whole file for broad questions instead of returning just the beginning.
  const ranked = chunks.filter(chunk => chunk.score > 0).sort((a, b) => b.score - a.score)
  const selected = new Set(ranked.slice(0, 5))
  if (chunks.length <= 5) return chunks
  for (let i = 0; i < 5 && selected.size < 5; i++) {
    selected.add(chunks[Math.round(i * (chunks.length - 1) / 4)])
  }
  return [...selected]
}

export async function relevantFiles(files, question) {
  const chunks = retrieve(files, question, true)
  if (chunks.length <= 5 || /summari[sz]e|overview|explain (?:about )?(?:this|the) (?:file|document)/i.test(question)) return retrieve(files, question)
  // Keep inference bounded for very large PDFs while including exact matches and distributed samples.
  const candidates = chunks.length <= 80 ? chunks : [...new Set([
    ...chunks.slice().sort((a,b) => b.score - a.score).slice(0,40),
    ...Array.from({length:40}, (_,i) => chunks[Math.round(i*(chunks.length-1)/39)])
  ])]
  try { return (await semanticRank(candidates, question)).slice(0,5) }
  catch { return retrieve(files, question) }
}
