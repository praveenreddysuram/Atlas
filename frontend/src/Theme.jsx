import { createContext, useContext, useState } from 'react'

const themes = [
  ['classic', 'Classic · Charcoal & White'],
  ['light', 'Light · Pearl & White'],
  ['dark', 'Dark · Midnight & Slate'],
  ['ocean', 'Ocean · Navy & Ice'],
  ['forest', 'Forest · Green & Cream'],
  ['lavender', 'Lavender · Plum & Lilac'],
  ['espresso', 'Espresso · Coffee & Sand'],
]
const ThemeContext = createContext(null)
const storageKey = 'atlas-theme'
export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      return themes.some(([id]) => id === saved) ? saved : 'classic'
    } catch { return 'classic' }
  })
  function changeTheme(value) {
    if (!themes.some(([id]) => id === value)) return
    setTheme(value)
    try { localStorage.setItem(storageKey, value) } catch { /* Theme still works when storage is unavailable. */ }
  }
  return <ThemeContext.Provider value={{ theme, changeTheme }}><div className="atlas-app" data-theme={theme}>{children}</div></ThemeContext.Provider>
}
export function ThemePicker() {
  const { theme, changeTheme } = useContext(ThemeContext)
  return <label className="theme-picker"><span><span className="theme-swatch" aria-hidden="true" /> Appearance</span><select aria-label="Colour theme" value={theme} onChange={event => changeTheme(event.target.value)}>{themes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
}
