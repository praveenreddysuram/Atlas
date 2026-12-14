import { afterEach, expect, test, vi } from 'vitest'
import { chatApi } from './api.js'
afterEach(() => vi.unstubAllGlobals())
function respond(chunks) {
  const encoder = new TextEncoder()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new ReadableStream({
    start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); controller.close() },
  }), { headers: { 'Content-Type': 'text/event-stream' } })))
}
test('stream parser handles events split across network chunks', async () => {
  respond(['data: {"type":"del', 'ta","text":"Hello"}\n', '\ndata: {"type":"done","messages":[]}\n\n'])
  const events = []
  await chatApi.send('chat', 'Hi', event => events.push(event))
  expect(events).toEqual([{ type: 'delta', text: 'Hello' }, { type: 'done', messages: [] }])
})
test('an interrupted stream is not treated as a completed reply', async () => {
  respond(['data: {"type":"delta","text":"Partial"}\n\n'])
  await expect(chatApi.send('chat', 'Hi', () => {})).rejects.toThrow('connection ended')
})
test('stream errors surface to the user', async () => {
  respond(['data: {"type":"error","error":"Please retry"}\n\n'])
  await expect(chatApi.send('chat', 'Hi', () => {})).rejects.toThrow('Please retry')
})
