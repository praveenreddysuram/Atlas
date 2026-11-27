import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi } from '../api.js'
import AuthLayout from '../components/AuthLayout.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'

const initialValues = { name: '', email: '', password: '', confirmPassword: '' }

const SignUp = () => {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [createdUser, setCreatedUser] = useState(null)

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

    if (!values.name.trim()) nextErrors.name = 'Name is required.'

    if (!values.email.trim()) nextErrors.email = 'Email is required.'
    else if (!/^\S+@\S+\.\S+$/.test(values.email))
      nextErrors.email = 'Enter a valid email address.'

    if (values.password.length < 8)
      nextErrors.password = 'Use at least 8 characters.'

    if (values.confirmPassword !== values.password)
      nextErrors.confirmPassword = 'Passwords do not match.'

    setErrors(nextErrors)
    setSubmitted(false)

    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setFormError('')

    try {
      const data = await authApi.register(values)
      setCreatedUser(data.user)
      setSubmitted(true)
      setValues(initialValues)
    } catch (error) {
      if (error.data?.errors) setErrors(error.data.errors)
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Get started free. No credit card needed."
      footer={
        <>
          Already have an account? <Link to="/signin">Sign in</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField id="name" label="Full name" error={errors.name}>
          <input
            id="name"
            name="name"
            type="text"
            value={values.name}
            onChange={handleChange}
            placeholder="Alex Morgan"
            autoComplete="name"
          />
        </FormField>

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

        <FormField
          id="password"
          label="Password"
          error={errors.password}
          hint="At least 8 characters."
        >
          <PasswordInput
            id="password"
            value={values.password}
            onChange={handleChange}
            autoComplete="new-password"
          />
        </FormField>

        <FormField
          id="confirmPassword"
          label="Confirm password"
          error={errors.confirmPassword}
        >
          <PasswordInput
            id="confirmPassword"
            value={values.confirmPassword}
            onChange={handleChange}
          />
        </FormField>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        {submitted && (
          <p className="form-success" role="status">
            Account created for {createdUser?.email}. You can sign in now.
          </p>
        )}

        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>

        <p className="terms">
          By continuing, you agree to our <a href="#terms">Terms</a> and{' '}
          <a href="#privacy">Privacy Policy</a>.
        </p>
      </form>
    </AuthLayout>
  )
}

export default SignUp
