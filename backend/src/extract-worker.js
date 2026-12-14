import { parentPort, workerData } from 'node:worker_threads'

let ocr
async function recognize(bytes) {
  if (!ocr) {
    const { createWorker } = await import('tesseract.js')
    const { default: english } = await import('@tesseract.js-data/eng')
    ocr = await createWorker('eng', 1, { langPath: english.langPath, gzip: true, cacheMethod: 'none' })
    await ocr.setParameters({ tessedit_pageseg_mode: '6' })
  }
  const { data } = await ocr.recognize(bytes)
  return data.text.trim()
}

async function readScan(page) {
  const { createCanvas } = await import('@napi-rs/canvas')
  const { width, height } = page.getViewport({ scale: 1 })
  const scale = Math.min(3, 3000 / Math.max(width, height), Math.sqrt(5000000 / (width * height)))
  if (!Number.isFinite(scale) || !(scale > 0)) throw new Error('Invalid PDF page size.')
  const viewport = page.getViewport({ scale })
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  return recognize(canvas.toBuffer('image/png'))
}

try {
  const bytes = Buffer.from(workerData.data, 'base64')
  let pages
  if (/\.pdf$/i.test(workerData.name)) {
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('This file is not a valid PDF.')
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false })
    try {
      const doc = await task.promise
      if (doc.numPages > 100) throw new Error('Use a PDF with at most 100 pages.')
      pages = []; let total = 0
      for (let number = 1; number <= doc.numPages; number++) {
        const page = await doc.getPage(number)
        const content = await page.getTextContent()
        const native = content.items.map(item => item.str || '').join(' ').trim()
        const text = native || await readScan(page)
        total += text.length
        if (total > 500000) throw new Error('Document text exceeds 500,000 characters.')
        pages.push(text); page.cleanup()
      }
    } finally { await task.destroy() }
  } else if (/\.(png|jpe?g)$/i.test(workerData.name)) {
    const { imageSize } = await import('image-size')
    const { width, height, type } = imageSize(bytes)
    if (!['png', 'jpg'].includes(type) || !width || !height || width * height > 16000000 || Math.max(width, height) > 10000) {
      throw new Error('Use a PNG or JPEG up to 16 megapixels and 10,000 pixels per side.')
    }
    const recognized = await recognize(bytes)
    pages = recognized ? [recognized] : []
  } else if (/\.(docx|pptx|xlsx|odt|ods|odp)$/i.test(workerData.name)) {
    const { officeText } = await import('./office.js')
    pages = [await officeText(bytes)]
  } else if (/\.doc$/i.test(workerData.name)) {
    const { default: WordExtractor } = await import('word-extractor')
    pages = [(await new WordExtractor().extract(bytes)).getBody()]
  } else {
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = null }
    if (text === null || text.includes('\0')) pages = []
    else if (text.length > 500000 || text.includes('\0')) throw new Error('Use a UTF-8 text file under 500,000 characters.')
    else pages = [text]
  }
  if (pages.join('').length > 500000) throw new Error('Document text exceeds 500,000 characters.')
  if (pages.length && !pages.join('').trim()) throw new Error('No readable text found. Try a clearer scan with printed English text.')
  parentPort.postMessage({ pages })
} catch (error) { parentPort.postMessage({ error: error.message }) }

finally { await ocr?.terminate() }
