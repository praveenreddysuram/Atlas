import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi } from '../api.js'
import AuthLayout from '../components/AuthLayout.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'

const initialValues = { email: '', password: '' }

const SignIn = () => {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [user, setUser] = useState(null)

  const handleChange = (event) => {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: '' }))
    setFormError('')
    setSubmitted(false)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const nextErrors = {}

    if (!values.email.trim()) nextErrors.email = 'Email is required.'
    else if (!/^\S+@\S+\.\S+$/.test(values.email))
      nextErrors.email = 'Enter a valid email address.'

    if (!values.password) nextErrors.password = 'Password is required.'

    setErrors(nextErrors)
    setSubmitted(false)

    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setFormError('')

    try {
      const data = await authApi.login(values)
      setUser(data.user)
      setSubmitted(true)
    } catch (error) {
      if (error.data?.errors) setErrors(error.data.errors)
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSignOut = async () => {
    try {
      await authApi.logout()
    } catch {
      // Clear the local session even if the request fails.
    }

    setUser(null)
    setSubmitted(false)
    setValues(initialValues)
    setErrors({})
    setFormError('')
  }

  return (
    <AuthLayout
      title="Sign in to your account"
      subtitle="Enter your details below to continue."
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
            <input type="checkbox" name="remember" />
            <span>Remember me</span>
          </label>
          <a href="#reset" className="text-link">
            Forgot password?
          </a>
        </div>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        {submitted && (
          <div className="form-success" role="status">
            <span>Signed in as {user?.name}. Your session is ready.</span>
            <button type="button" className="text-button" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        )}

        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default SignIn
