import { useState } from 'react'
import { Segmented } from '../components/Fields'
import { getTheme, setTheme, type Theme } from '../lib/theme'

export function AppearanceCard() {
  const [theme, setLocal] = useState<Theme>(getTheme)
  return (
    <section className="card" aria-label="Appearance">
      <Segmented<Theme>
        name="theme"
        legend="Appearance"
        value={theme}
        options={[
          { value: 'dark', label: 'Dark' },
          { value: 'light', label: 'Light' },
          { value: 'system', label: 'Match phone' },
        ]}
        onChange={(t) => {
          setTheme(t)
          setLocal(t)
        }}
      />
    </section>
  )
}
