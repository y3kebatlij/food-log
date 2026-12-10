import { SwitchRow } from '../components/Fields'
import { useToast } from '../components/Toast'
import { NUTRIENTS } from '../lib/nutrients'
import { useStore } from '../lib/store'

// Story 1: hide nutrients you don't care about. Calories are always shown.
export function NutrientToggles() {
  const { data, setHidden } = useStore()
  const toast = useToast()

  const toggle = async (key: (typeof NUTRIENTS)[number]['key'], show: boolean) => {
    const hidden = show ? data.hidden.filter((k) => k !== key) : [...data.hidden, key]
    try {
      await setHidden(hidden)
    } catch {
      toast("Couldn't save. Try again.")
    }
  }

  return (
    <section className="card" aria-labelledby="nutrients-title">
      <h2 id="nutrients-title" className="card-title">
        Nutrients on Today
      </h2>
      <p className="meta" style={{ marginBottom: 'var(--space-3)' }}>
        Turn off any you don't want to track. Calories are always shown.
      </p>
      <div className="rows">
        {NUTRIENTS.map((n) => (
          <SwitchRow
            key={n.key}
            id={`show-${n.key}`}
            label={n.label}
            hint={n.group === 'more' ? 'Under "More nutrients"' : n.kind === 'less' ? 'Limit' : undefined}
            checked={!data.hidden.includes(n.key)}
            onChange={(checked) => toggle(n.key, checked)}
          />
        ))}
      </div>
    </section>
  )
}
