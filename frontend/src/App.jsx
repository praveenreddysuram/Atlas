import { ThemeProvider } from './Theme.jsx'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './AuthContext.jsx'
import SignIn from './pages/SignIn.jsx'
import SignUp from './pages/SignUp.jsx'
import Chat from './pages/Chat.jsx'
function SessionRoutes() {
  const { user, loading, error, refresh } = useAuth()
  if (loading) return <main className="auth-panel" role="status">Opening Atlas AI...</main>
  if (error) return <main className="auth-panel"><p role="alert">{error}</p><button onClick={refresh}>Retry</button></main>
  return <Routes>
    <Route path="/" element={<Chat key={user?.id || 'guest'} />} />
    <Route path="/signin" element={user ? <Navigate to="/" replace /> : <SignIn />} />
    <Route path="/signup" element={user ? <Navigate to="/" replace /> : <SignUp />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
}
export default function App() { return <ThemeProvider><AuthProvider><SessionRoutes /></AuthProvider></ThemeProvider> }

