import { fromBufferPromise } from 'yauzl'
import { SaxesParser } from 'saxes'

function readPart(xml, strings) {
  const parser = new SaxesParser()
  const output = []
  let shared = false, inValue = false, value = '', item = null
  parser.on('doctype', () => { throw new Error('Unexpected document type declaration.') })
  parser.on('opentag', tag => {
    const name = tag.name.split(':').pop()
    if (name === 'si') item = ''
    if (name === 'c') shared = tag.attributes.t === 's'
    if (name === 'v') { inValue = true; value = '' }
    if (['br', 'tab', 'line-break'].includes(name)) output.push(' ')
  })
  parser.on('text', text => {
    if (inValue) value += text
    else if (item !== null) item += text
    else output.push(text)
  })
  parser.on('closetag', tag => {
    const name = tag.name.split(':').pop()
    if (name === 'si') { strings.push(item); item = null }
    if (name === 'v') { inValue = false; output.push(shared ? strings[Number(value)] || '' : value) }
    if (['p', 'row', 'h'].includes(name)) output.push('\n')
    if (['c', 'tc', 'table-cell'].includes(name)) output.push('\t')
  })
  parser.write(xml).close()
  return output.join('').trim()
}

export async function officeText(bytes) {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true })
  const parts = [], strings = []
  let size = 0
  try {
    if (zip.entryCount > 5000) throw new Error('Too many Office file entries.')
    for await (const entry of zip.eachEntry()) {
      if (!/^(word\/document|content|ppt\/slides\/slide\d+|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(entry.fileName)) continue
      size += entry.uncompressedSize
      if (size > 16000000) throw new Error('Office document expands beyond 16 MB.')
      const stream = await zip.openReadStreamPromise(entry)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      parts.push({ name: entry.fileName, xml: Buffer.concat(chunks).toString('utf8') })
    }
  } finally { zip.close() }
  parts.sort((a,b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  let result = ''
  for (const part of parts) {
    const text = readPart(part.xml, strings)
    if (text) result += text + '\n'
    if (result.length > 500000) throw new Error('Document text exceeds 500,000 characters.')
  }
  return result.trim()
}
