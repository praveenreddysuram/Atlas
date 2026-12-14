const EMAIL_PATTERN = /^\S+@\S+\.\S+$/

const clean = (value) => (typeof value === 'string' ? value.trim() : '')

export function parseRegister(body = {}) {
  body = body && typeof body === 'object' ? body : {}
  const name = clean(body.name)
  const email = clean(body.email).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : ''

  const errors = {}

  if (!name) errors.name = 'Name is required.'
  else if (name.length > 80) errors.name = 'Name is too long.'

  if (!email) errors.email = 'Email is required.'
  else if (email.length > 254) errors.email = 'Email is too long.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address.'

  if (password.length < 8) errors.password = 'Use at least 8 characters.'
  else if (Buffer.byteLength(password, 'utf8') > 72) errors.password = 'Use at most 72 UTF-8 bytes for your password.'

  if (!confirmPassword) errors.confirmPassword = 'Please confirm your password.'
  else if (confirmPassword !== password) errors.confirmPassword = 'Passwords do not match.'

  return { value: { name, email, password, confirmPassword }, errors }
}

export function parseLogin(body = {}) {
  body = body && typeof body === 'object' ? body : {}
  const email = clean(body.email).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''

  const errors = {}

  if (!email) errors.email = 'Email is required.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address.'

  if (!password) errors.password = 'Password is required.'
  else if (Buffer.byteLength(password, 'utf8') > 72) errors.password = 'Use at most 72 UTF-8 bytes for your password.'

  if (email.length > 254) errors.email = 'Email is too long.'
  if (body.remember !== undefined && typeof body.remember !== 'boolean') errors.remember = 'Invalid remember preference.'
  return { value: { email, password, remember: body.remember === true }, errors }
}
