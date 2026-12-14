import { render, screen, waitFor, cleanup, within, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi, test, expect, beforeEach, afterEach } from 'vitest'
import App from './App.jsx'
import { authApi, chatApi } from './api.js'
vi.mock('./api.js', () => ({ authApi: { me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn() }, chatApi: { documents: vi.fn(), models: vi.fn(), search: vi.fn(), list: vi.fn(), status: vi.fn(), create: vi.fn(), get: vi.fn(), send: vi.fn(), rename: vi.fn(), remove: vi.fn() } }))
const user = { id: 'user-1', name: 'Alex', email: 'alex@example.com' }
const unauthorized = () => Object.assign(new Error('Sign in required'), { status: 401 })
beforeEach(() => { vi.resetAllMocks(); chatApi.documents.mockResolvedValue({ documents: [] }); chatApi.models.mockResolvedValue({ models: [], managed: false, memoryGB: 16 }); chatApi.search.mockResolvedValue({ conversations: [] }); authApi.me.mockRejectedValue(unauthorized()); chatApi.list.mockResolvedValue({ conversations: [] }); chatApi.status.mockResolvedValue({ configured: true, model: 'test-model' }) })
afterEach(cleanup)
const mount = (route = '/signin') => render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>)
test('restores a session after page load', async () => {
  authApi.me.mockResolvedValue({ user })
  mount()
  expect(await screen.findByRole('heading', { name: /Welcome, Alex/ })).toBeTruthy()
})
test('failed logout preserves the session and permits retry', async () => {
  authApi.me.mockResolvedValue({ user })
  authApi.logout.mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce({})
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Sign out failed: Network unavailableDismiss')
  expect(screen.getByRole('heading', { name: /Welcome, Alex/ })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByRole('heading', { name: /A little curiosity/ })).toBeTruthy()
})
test('login sends remember preference and enters authenticated view', async () => {
  authApi.login.mockResolvedValue({ user })
  mount()
  await userEvent.type(await screen.findByLabelText('Email address'), user.email)
  await userEvent.type(screen.getByLabelText('Password', { exact: true }), 'password123')
  await userEvent.click(screen.getByLabelText('Remember me'))
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  expect(authApi.login).toHaveBeenCalledWith({ email: user.email, password: 'password123', remember: true })
})
test('registration signs in immediately and links validation messages to inputs', async () => {
  authApi.register.mockResolvedValue({ user })
  mount('/signup')
  await userEvent.click(await screen.findByRole('button', { name: 'Create account' }))
  const name = screen.getByLabelText('Full name')
  expect(name.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(name.getAttribute('aria-describedby')).textContent).toBe('Name is required.')
  await userEvent.type(name, user.name)
  await userEvent.type(screen.getByLabelText('Email address'), user.email)
  await userEvent.type(screen.getByLabelText('Password', { exact: true }), 'password123')
  await userEvent.type(screen.getByLabelText('Confirm password'), 'password123')
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByRole('heading', { name: /Welcome, Alex/ })).toBeTruthy()
})
test('expired session returns to sign in on window focus', async () => {
  authApi.me.mockResolvedValueOnce({ user }).mockRejectedValue(unauthorized())
  mount()
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  window.dispatchEvent(new Event('focus'))
  await waitFor(() => expect(screen.getByRole('heading', { name: /A little curiosity/ })).toBeTruthy())
})

test('new conversation sends a message and renders a streamed reply', async () => {
  authApi.me.mockResolvedValue({ user })
  const conversation = { id: 'chat-1', title: 'Hello Atlas' }
  chatApi.create.mockResolvedValue({ conversation, messages: [] })
  chatApi.send.mockImplementation(async (_id, content, onEvent) => {
    onEvent({ type: 'delta', text: 'Hello, **Alex**!' })
    onEvent({ type: 'done', conversation, messages: [{ id: 1, role: 'user', content }, { id: 2, role: 'assistant', content: 'Hello, **Alex**!' }] })
  })
  mount('/')
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  await userEvent.type(screen.getByLabelText('Message Atlas AI'), 'Hello Atlas')
  await userEvent.click(screen.getByRole('button', { name: 'Send', exact: true }))
  expect(await screen.findByRole('button', { name: 'Copy reply' })).toBeTruthy()
  expect(chatApi.send).toHaveBeenCalledWith('chat-1', 'Hello Atlas', expect.any(Function), expect.any(AbortSignal), [])
  expect(screen.getByText('Alex', { selector: '.message-content strong' })).toBeTruthy()
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Message Atlas AI')))
})
test('provider failure preserves the draft for retry', async () => {
  authApi.me.mockResolvedValue({ user })
  chatApi.create.mockResolvedValue({ conversation: { id: 'chat-1', title: 'New chat' }, messages: [] })
  chatApi.send.mockRejectedValue(new Error('AI unavailable'))
  chatApi.get.mockResolvedValue({ messages: [] })
  mount('/')
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  await userEvent.type(screen.getByLabelText('Message Atlas AI'), 'Try this again')
  await userEvent.click(screen.getByRole('button', { name: 'Send', exact: true }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'AI unavailableDismiss')
  expect(screen.getByLabelText('Message Atlas AI').value).toBe('Try this again')
})

test('conversation actions are available from each row menu and target that conversation', async () => {
  authApi.me.mockResolvedValue({ user })
  const conversations = [
    { id: 'chat-1', title: 'First conversation' },
    { id: 'chat-2', title: 'Second conversation' },
  ]
  chatApi.list
    .mockResolvedValueOnce({ conversations })
    .mockResolvedValueOnce({ conversations })
    .mockResolvedValueOnce({ conversations: [conversations[1]] })
  chatApi.get.mockResolvedValue({ messages: [] })
  mount('/')
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  await userEvent.click(await screen.findByRole('button', { name: 'Second conversation' }))
  expect(await screen.findByText('Second conversation', { selector: '.topbar-left strong' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Actions for First conversation' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
  const renameDialog = screen.getByRole('dialog')
  const titleInput = within(renameDialog).getByLabelText('Conversation name')
  await userEvent.clear(titleInput)
  await userEvent.type(titleInput, 'Updated conversation')
  await userEvent.click(within(renameDialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(chatApi.rename).toHaveBeenCalledWith('chat-1', 'Updated conversation'))
  expect(await screen.findByText('Second conversation', { selector: '.topbar-left strong' })).toBeTruthy()

  await userEvent.click(screen.getByRole('button', { name: 'Actions for First conversation' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
  const deleteDialog = screen.getByRole('dialog')
  await userEvent.click(within(deleteDialog).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(chatApi.remove).toHaveBeenCalledWith('chat-1'))
  expect(screen.queryByRole('button', { name: 'First conversation' })).toBeNull()
  expect(await screen.findByText('Second conversation', { selector: '.topbar-left strong' })).toBeTruthy()
})

test('focus and periodic session refresh do not cancel a streaming reply', async () => {
  const interval = vi.spyOn(globalThis, 'setInterval')
  authApi.me.mockImplementation(async () => ({ user: { ...user } }))
  chatApi.create.mockResolvedValue({ conversation: { id: 'stream-chat', title: 'New chat' }, messages: [] })
  let finish, signal
  chatApi.send.mockImplementation((_id, _content, _event, requestSignal) => {
    signal = requestSignal
    return new Promise(resolve => { finish = resolve })
  })
  try {
    mount('/')
    await screen.findByRole('heading', { name: /Welcome, Alex/ })
    await userEvent.type(screen.getByLabelText('Message Atlas AI'), 'Long question')
    await userEvent.click(screen.getByRole('button', { name: 'Send', exact: true }))
    await waitFor(() => expect(signal).toBeDefined())
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(signal.aborted).toBe(false)
    const tick = interval.mock.calls.find(call => call[1] === 60000)[0]
    await act(async () => { await tick() })
    expect(signal.aborted).toBe(false)
    expect(chatApi.list).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
  } finally { interval.mockRestore() }
})

test('earlier messages can be loaded without losing the current page', async () => {
  authApi.me.mockResolvedValue({ user })
  chatApi.list.mockResolvedValue({ conversations: [{ id: 'paged', title: 'Long conversation' }] })
  chatApi.get.mockResolvedValueOnce({ messages: [{ id: 51, role: 'assistant', content: 'Recent answer' }], nextBefore: 51 })
    .mockResolvedValueOnce({ messages: [{ id: 1, role: 'user', content: 'Earlier question' }], nextBefore: null })
  mount('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Long conversation' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Load earlier messages' }))
  expect(await screen.findByText('Earlier question')).toBeTruthy()
  expect(screen.getByText('Recent answer')).toBeTruthy()
  expect(chatApi.get).toHaveBeenLastCalledWith('paged', 51)
  expect(screen.queryByRole('button', { name: 'Load earlier messages' })).toBeNull()
})

test('streaming respects scrolling up and resumes following near the bottom', async () => {
  authApi.me.mockResolvedValue({ user })
  chatApi.create.mockResolvedValue({ conversation: { id: 'scroll-chat', title: 'Test' }, messages: [] })
  let emit, finish
  chatApi.send.mockImplementation((_id, _content, onEvent) => {
    emit = onEvent
    return new Promise(resolve => { finish = resolve })
  })
  mount('/')
  await screen.findByRole('heading', { name: /Welcome, Alex/ })
  await userEvent.type(screen.getByLabelText('Message Atlas AI'), 'Explain something')
  await userEvent.click(screen.getByRole('button', { name: 'Send', exact: true }))
  await waitFor(() => expect(emit).toBeDefined())
  const area = document.querySelector('.chat-scroll')
  Object.defineProperties(area, { scrollHeight: { configurable: true, value: 2000 }, clientHeight: { configurable: true, value: 500 } })
  area.scrollTop = 300
  fireEvent.scroll(area)
  await act(async () => { emit({ type: 'delta', text: 'First text' }) })
  expect(area.scrollTop).toBe(300)
  area.scrollTop = 1490
  fireEvent.scroll(area)
  await act(async () => { emit({ type: 'delta', text: ' More text' }) })
  expect(area.scrollTop).toBe(2000)
  area.scrollTop = 250
  fireEvent.scroll(area)
  await act(async () => { finish() })
  expect(area.scrollTop).toBe(250)
  expect(document.activeElement).toBe(screen.getByLabelText('Message Atlas AI'))
})

test('copies only the selected assistant code block with whitespace intact', async () => {
  const actions = userEvent.setup()
  authApi.me.mockResolvedValue({ user })
  chatApi.list.mockResolvedValue({ conversations: [{ id: 'code', title: 'Code examples' }] })
  chatApi.get.mockResolvedValue({ messages: [{ id: 2, role: 'assistant',
    content: 'Example with `inline` code.\n\n~~~js\nfirst()\n~~~\n\n~~~python\nif ready:\n    run()\n~~~' }] })
  mount('/')
  await actions.click(await screen.findByRole('button', { name: 'Code examples' }))
  const buttons = await screen.findAllByRole('button', { name: 'Copy code' })
  expect(buttons).toHaveLength(2)
  await actions.click(buttons[1])
  expect(await navigator.clipboard.readText()).toBe('if ready:\n    run()\n')
  expect(screen.getByText('Copied')).toBeTruthy()
})
