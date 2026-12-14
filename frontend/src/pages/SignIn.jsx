import { useAuth } from '../AuthContext.jsx'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi } from '../api.js'
import AuthLayout from '../components/AuthLayout.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'

const initialValues = { email: '', password: '', remember: false }

const SignIn = () => {
  const { setUser } = useAuth()
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target
    setValues((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
    setErrors((current) => ({ ...current, [name]: '' }))
    setFormError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const nextErrors = {}

    if (!values.email.trim()) nextErrors.email = 'Email is required.'
    else if (!/^\S+@\S+\.\S+$/.test(values.email.trim()))
      nextErrors.email = 'Enter a valid email address.'

    if (!values.password) nextErrors.password = 'Password is required.'

    if (new TextEncoder().encode(values.password).length > 72) nextErrors.password = 'Use at most 72 UTF-8 bytes for your password.'
    if (values.email.trim().length > 254) nextErrors.email = 'Email is too long.'
    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setFormError('')

    try {
      const data = await authApi.login(values)
      setUser(data.user)
    } catch (error) {
      if (error.data?.errors) setErrors(error.data.errors)
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout
      title="Sign in to Atlas AI"
      subtitle="Your ideas and conversations, right where you left them."
      footer={
        <>
          Don&apos;t have an account? <Link to="/signup">Create one</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField id="email" label="Email address" error={errors.email}>
          <input
            id="email"
            name="email"
            type="email"
            value={values.email}
            onChange={handleChange}
            placeholder="you@company.com"
            autoComplete="email"
          />
        </FormField>

        <FormField id="password" label="Password" error={errors.password}>
          <PasswordInput
            id="password"
            value={values.password}
            onChange={handleChange}
          />
        </FormField>

        <div className="form-row">
          <label className="checkbox-label">
            <input type="checkbox" name="remember" checked={values.remember} onChange={handleChange} />
            <span>Remember me</span>
          </label>

        </div>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}


        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default SignIn
