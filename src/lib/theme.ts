// Appearance: Dark (default, house style), Light, or Match phone. Saved in localStorage so it
// applies before the data loads (no flash of the wrong colors).
import { readSetting, writeSetting } from './platform'

export type Theme = 'dark' | 'light' | 'system'

export function getTheme(): Theme {
  const saved = readSetting('theme')
  return saved === 'light' || saved === 'system' ? saved : 'dark'
}

export function applyTheme(theme: Theme = getTheme()): void {
  document.documentElement.dataset.theme = theme
}

export function setTheme(theme: Theme): void {
  writeSetting('theme', theme)
  applyTheme(theme)
}
