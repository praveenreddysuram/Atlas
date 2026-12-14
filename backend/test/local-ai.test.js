import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.AI_PROVIDER = 'local'
process.env.LOCAL_AI_URL = 'http://127.0.0.1:11435/v1'
const { localBaseURL, aiGateway } = await import('../src/ai.js')
test('local provider rejects external endpoints', () => {
  for (const url of ['https://api.openai.com/v1', 'http://example.com/v1', 'http://user:pass@127.0.0.1/v1']) {
    process.env.LOCAL_AI_URL = url
    assert.throws(localBaseURL, /127.0.0.1/)
  }
  process.env.LOCAL_AI_URL = 'http://127.0.0.1:11435/v1'
})
test('local stream targets loopback, blocks redirects and emits completion', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).hostname, '127.0.0.1')
    assert.equal(options.redirect, 'error')
    const body = JSON.parse(options.body)
    assert.equal(body.model, 'atlas-local')
    assert.equal(body.messages.at(-1).content, 'Hello')
    const events = [
      { choices: [{ delta: { content: 'Local answer' }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]
    return new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const events = []
  for await (const event of aiGateway.stream([{ role: 'user', content: 'Hello' }], new AbortController().signal)) events.push(event)
  assert.deepEqual(events, [{ type: 'response.output_text.delta', delta: 'Local answer' }, { type: 'response.completed' }])
})

test('local title generation stays on loopback and requests a short title', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).hostname, '127.0.0.1')
    assert.equal(options.redirect, 'error')
    const body = JSON.parse(options.body)
    assert.equal(body.model, 'atlas-local')
    assert.equal(body.stream, false)
    assert.equal(body.max_tokens, 24)
    assert.match(body.messages[0].content, /Java Programming Language/)
    assert.equal(body.messages.at(-1).content, 'What is Java?')
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Java Programming Language' } }],
    }), { headers: { 'Content-Type': 'application/json' } })
  })
  assert.equal(await aiGateway.title('What is Java?', new AbortController().signal), 'Java Programming Language')
})

test('status distinguishes a ready model, loading model and offline service', async t => {
  const { aiStatus } = await import('../src/ai.js')
  const stub = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: [{ id: 'atlas-local' }] })))
  assert.equal((await aiStatus()).state, 'ready')
  stub.mock.mockImplementation(async () => new Response('{}', { status: 503 }))
  assert.equal((await aiStatus()).state, 'loading')
  stub.mock.mockImplementation(async () => { throw new Error('Offline') })
  assert.equal((await aiStatus()).state, 'offline')
})
