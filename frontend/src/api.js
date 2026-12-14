const API_BASE = '/api'

async function request(path, options = {}) {
  const { headers, ...rest } = options

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
    })
  } catch {
    throw new Error('Could not connect. Please check your connection and try again.')
  }

  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    const error = new Error(data?.error || 'Something went wrong. Please try again.')
    error.status = response.status
    error.data = data
    throw error
  }

  return data
}

export const authApi = {
  register: (payload) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  updateProfile: name => request('/auth/me', { method: 'PATCH', body: JSON.stringify({ name }) }),
  me: () => request('/auth/me'),
}

export const chatApi = {
  trash:()=>request('/chats/trash'),
  undo:id=>request('/chats/'+id+'/undo',{method:'POST',body:'{}'}),
  library:id=>request('/chats/'+id+'/library'),
  preview:(id,file)=>request('/chats/'+id+'/preview/'+file),
  projectFiles: () => request('/chats/project-files'),
  dictate: (audio,language) => request('/chats/dictate', {method:'POST', body:JSON.stringify({audio,language})}),
  temporary: (turns,assistant,signal) => request('/chats/temporary', {method:'POST', signal, body:JSON.stringify({turns,assistant})}),
  search: q => request('/chats/search?q=' + encodeURIComponent(q)),
  models: () => request('/chats/models'),
  selectModel: id => request('/chats/models/select', { method: 'POST', body: JSON.stringify({ id }) }),
  backup: () => request('/chats/backup'),
  restore: data => request('/chats/restore', { method: 'POST', body: JSON.stringify(data) }),
  export: (id, format) => request('/chats/' + id + '/export?format=' + format),
  branch: (id, messageId) => request('/chats/' + id + '/branch', { method: 'POST', body: JSON.stringify({ messageId }) }),
  documents: id => request('/chats/' + id + '/documents'),
  upload: (id, name, data) => request('/chats/' + id + '/documents', { method: 'POST', body: JSON.stringify({ name, data }) }),
  removeDocument: (id, documentId) => request('/chats/' + id + '/documents/' + documentId, { method: 'DELETE' }),
  status: () => request('/chats/status'),
  list: () => request('/chats'),
  create: () => request('/chats', { method: 'POST', body: '{}' }),
  get: (id, before) => request(`/chats/${id}${before ? `?before=${before}` : ''}`),
  update: (id, changes) => request(`/chats/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  rename: (id, title) => request(`/chats/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  remove: id => request(`/chats/${id}`, { method: 'DELETE' }),
  async send(id, content, onEvent, signal, documentIds = [], preferences = {}) {
    const response = await fetch(`/api/chats/${id}/messages`, {
      method: 'POST', credentials: 'include', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, documentIds, ...preferences }),
    })
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      const error = new Error(data.error || 'Could not send your message.')
      error.status = response.status
      throw error
    }
    const reader = response.body.getReader(), decoder = new TextDecoder()
    let buffer = '', complete = false
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let boundary
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          if (!frame.startsWith('data: ')) continue
          const event = JSON.parse(frame.slice(6))
          if (event.type === 'error') throw new Error(event.error)
          if (event.type === 'done') complete = true
          onEvent(event)
        }
      }
      if (!complete) throw new Error('The connection ended before the reply finished. Please try again.')
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  },
}
