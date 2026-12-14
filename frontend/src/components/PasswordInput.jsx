import { useState } from 'react'

const PasswordInput = ({ id, value, onChange, placeholder = '••••••••', autoComplete, ...inputProps }) => {
  const [visible, setVisible] = useState(false)

  const resolvedAutoComplete =
    autoComplete || (id === 'confirmPassword' ? 'new-password' : 'current-password')

  return (
    <div className="input-with-action">
      <input
        {...inputProps}
        id={id}
        name={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={resolvedAutoComplete}
      />
      <button
        className="input-action"
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}

export default PasswordInput
