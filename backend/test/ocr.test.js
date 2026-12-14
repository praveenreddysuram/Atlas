import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { extractDocument, retrieve } from '../src/documents.js'

test('OCR reads an image and an image-only PDF for retrieval', async () => {
  const canvas = createCanvas(850, 180)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 850, 180)
  ctx.fillStyle = 'black'
  ctx.font = '54px Arial'
  ctx.fillText('Atlas reference 4826', 45, 105)
  const jpeg = canvas.toBuffer('image/jpeg')
  for (const [name, bytes] of [['scan.png', canvas.toBuffer('image/png')], ['scan.jpg', jpeg]]) {
    const pages = await extractDocument(name, bytes.toString('base64'))
    assert.match(pages[0], /reference 4826/i)
  }
  const operators = 'q 425 0 0 90 0 0 cm /Scan Do Q'
  const pdf = Buffer.concat([Buffer.from(`%PDF-1.4
1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj
2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj
3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 425 90] /Resources <</XObject <</Scan 4 0 R>>>> /Contents 5 0 R>> endobj
4 0 obj <</Type /XObject /Subtype /Image /Width 850 /Height 180 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length}>> stream
`), jpeg, Buffer.from(`
endstream endobj
5 0 obj <</Length ${operators.length}>> stream
${operators}
endstream endobj
trailer <</Root 1 0 R>>
%%EOF`)])
  const pages = await extractDocument('scan.pdf', pdf.toString('base64'))
  const [hit] = retrieve([{ name: 'scan.pdf', pages: JSON.stringify(pages) }], 'reference')
  assert.match(hit.content, /reference 4826/i)
  assert.equal(hit.page, 1)
})
