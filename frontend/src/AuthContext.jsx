import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { authApi } from './api.js'
const AuthContext = createContext(null)
export function AuthProvider({ children }) {
  const [user, updateUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const generation = useRef(0)
  function setUser(value) { generation.current++; updateUser(value); setError('') }
  async function refresh() {
    const version = ++generation.current
    try { const data = await authApi.me(); if (version !== generation.current) return; updateUser(data.user); setError('') }
    catch (e) { if (version !== generation.current) return; if (e.status === 401) { updateUser(null); setError('') } else setError(e.message) }
    finally { if (version === generation.current) setLoading(false) }
  }
  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => { generation.current++; clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  async function logout() { await authApi.logout(); setUser(null) }
  return <AuthContext.Provider value={{ user, setUser, loading, error, refresh, logout }}>{children}</AuthContext.Provider>
}
export const useAuth = () => useContext(AuthContext)
