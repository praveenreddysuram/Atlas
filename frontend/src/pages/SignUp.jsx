import { useAuth } from '../AuthContext.jsx'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi } from '../api.js'
import AuthLayout from '../components/AuthLayout.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'

const initialValues = { name: '', email: '', password: '', confirmPassword: '' }

const SignUp = () => {
  const { setUser } = useAuth()
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  const handleChange = (event) => {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: '' }))
    setFormError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const nextErrors = {}

    if (!values.name.trim()) nextErrors.name = 'Name is required.'
    else if (values.name.trim().length > 80) nextErrors.name = 'Name is too long.'

    if (!values.email.trim()) nextErrors.email = 'Email is required.'
    else if (!/^\S+@\S+\.\S+$/.test(values.email.trim()))
      nextErrors.email = 'Enter a valid email address.'

    if (values.password.length < 8)
      nextErrors.password = 'Use at least 8 characters.'

    if (values.confirmPassword !== values.password)
      nextErrors.confirmPassword = 'Passwords do not match.'

    if (new TextEncoder().encode(values.password).length > 72) nextErrors.password = 'Use at most 72 UTF-8 bytes for your password.'
    if (values.email.trim().length > 254) nextErrors.email = 'Email is too long.'
    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setFormError('')

    try {
      const data = await authApi.register(values)
      setUser(data.user)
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
      title="Your next idea starts here"
      subtitle="Create an Atlas AI account to save your conversations."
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
          hint="At least 8 characters; at most 72 UTF-8 bytes."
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


        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>


      </form>
    </AuthLayout>
  )
}

export default SignUp
