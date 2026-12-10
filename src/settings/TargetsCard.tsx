import { useState } from 'react'
import { TextField } from '../components/Fields'
import { useToast } from '../components/Toast'
import { bmi, bmiCategory, suggestions, type TargetOverrides } from '../lib/goals'
import { useStore } from '../lib/store'

// Story 1: BMI, plus suggested calorie / protein / fiber targets you can change.
// A changed value is saved as an "override"; "Use suggested" removes it.

const TARGET_FIELDS: { key: keyof TargetOverrides; label: string; unit: string; min: number; max: number }[] = [
  { key: 'calories', label: 'Calories', unit: 'kcal', min: 1000, max: 6000 },
  { key: 'protein', label: 'Protein', unit: 'g', min: 20, max: 400 },
  { key: 'fiber', label: 'Fiber', unit: 'g', min: 10, max: 100 },
]

export function TargetsCard() {
  const { data, currentWeight, targets } = useStore()
  if (!data.profile || !currentWeight || !targets) return null

  const value = bmi(currentWeight, data.profile.heightIn)
  const suggested = suggestions(data.profile, currentWeight, data.overrides)

  return (
    <>
      <section className="card" aria-labelledby="bmi-title">
        <h2 id="bmi-title" className="meta">
          BMI
        </h2>
        <p className="stat">
          <span className="stat-value">{value}</span>
          <span>{bmiCategory(value)}</span>
        </p>
        <p className="meta">A screening number from height and weight, not a diagnosis.</p>
      </section>

      <section className="card" aria-labelledby="targets-title">
        <h2 id="targets-title" className="card-title">
          Daily targets
        </h2>
        <p className="meta" style={{ marginBottom: 'var(--space-3)' }}>
          Suggested from your details. Change any of them.
        </p>
        {TARGET_FIELDS.map((f) => (
          <TargetField key={`${f.key}-${targets[f.key]}`} field={f} current={targets[f.key]} suggested={suggested[f.key]} custom={data.overrides[f.key] !== undefined} />
        ))}
        <p className="meta">
          Other targets use FDA Daily Values, scaled to your calories where they depend on them. These are general
          estimates, not medical advice.
        </p>
      </section>
    </>
  )
}

function TargetField({
  field,
  current,
  suggested,
  custom,
}: {
  field: (typeof TARGET_FIELDS)[number]
  current: number
  suggested: number
  custom: boolean
}) {
  const { setOverride } = useStore()
  const toast = useToast()
  const [text, setText] = useState(String(current))
  const [error, setError] = useState<string | null>(null)

  const commit = async () => {
    const n = Math.round(Number(text))
    if (text.trim() === '' || !Number.isFinite(n) || n < field.min || n > field.max) {
      setError(`Enter ${field.min.toLocaleString()} to ${field.max.toLocaleString()} ${field.unit}.`)
      return
    }
    setError(null)
    if (n === current) return
    try {
      await setOverride(field.key, n === suggested ? undefined : n)
      toast(`${field.label} target saved`)
    } catch {
      toast("Couldn't save. Try again.")
    }
  }

  const useSuggested = async () => {
    try {
      await setOverride(field.key, undefined)
      toast(`${field.label} back to suggested`)
    } catch {
      toast("Couldn't save. Try again.")
    }
  }

  return (
    <TextField
      id={`target-${field.key}`}
      label={field.label}
      inputMode="numeric"
      autoComplete="off"
      suffix={field.unit}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      error={error}
      hint={
        custom ? (
          <>
            Your own target. Suggested: {suggested.toLocaleString()} {field.unit}.{' '}
            <button type="button" className="link-btn" onClick={useSuggested}>
              Use suggested
            </button>
          </>
        ) : (
          'Suggested'
        )
      }
    />
  )
}
