import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ThemePicker, ThemeProvider } from './Theme.jsx'

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })
const mount = () => render(<ThemeProvider><ThemePicker /></ThemeProvider>)

test('switches every palette and restores the saved choice on reload', async () => {
  const view = mount()
  const picker = screen.getByRole('combobox', { name: 'Colour theme' })
  for (const id of ['light', 'dark', 'ocean', 'forest', 'lavender', 'espresso', 'classic']) {
    await userEvent.selectOptions(picker, id)
    expect(document.querySelector('.atlas-app').dataset.theme).toBe(id)
    expect(localStorage.getItem('atlas-theme')).toBe(id)
  }
  await userEvent.selectOptions(picker, 'dark')
  view.unmount()
  mount()
  expect(screen.getByRole('combobox').value).toBe('dark')
  expect(document.querySelector('.atlas-app').dataset.theme).toBe('dark')
})

test('invalid stored themes fall back to classic', () => {
  localStorage.setItem('atlas-theme', 'unknown')
  mount()
  expect(document.querySelector('.atlas-app').dataset.theme).toBe('classic')
})

test('themes still change when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked') })
  mount()
  await userEvent.selectOptions(screen.getByRole('combobox'), 'forest')
  expect(document.querySelector('.atlas-app').dataset.theme).toBe('forest')
})
