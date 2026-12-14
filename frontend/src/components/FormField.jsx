import { cloneElement } from 'react'
const FormField = ({ label, id, error, children, hint }) => {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-message` : undefined, required: true })}
      {error ? (
        <p id={`${id}-message`} className="field-message error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-message`} className="field-message">{hint}</p>
      ) : null}
    </div>
  )
}

export default FormField
