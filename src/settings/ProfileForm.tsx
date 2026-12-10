import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Segmented, TextField } from '../components/Fields'
import { useToast } from '../components/Toast'
import { ACTIVITY, GOALS, type Activity, type Goal, type Sex } from '../lib/goals'
import { useStore } from '../lib/store'

// Story 1: age, sex, height, weight, activity and goal. Saving a new weight adds it to the
// weight history (one entry per day) and updates the suggestions.

type FieldName = 'age' | 'feet' | 'inches' | 'weight'

const RULES: Record<FieldName, { min: number; max: number; message: string }> = {
  age: { min: 13, max: 100, message: 'Enter an age from 13 to 100.' },
  feet: { min: 3, max: 8, message: 'Enter feet from 3 to 8.' },
  inches: { min: 0, max: 11.9, message: 'Enter inches from 0 to 11.' },
  weight: { min: 60, max: 700, message: 'Enter a weight from 60 to 700 lb.' },
}

function check(name: FieldName, raw: string): string | null {
  const value = Number(raw)
  if (raw.trim() === '' || !Number.isFinite(value)) return name === 'inches' ? null : RULES[name].message
  return value < RULES[name].min || value > RULES[name].max ? RULES[name].message : null
}

export function ProfileForm() {
  const { data, currentWeight, saveProfile } = useStore()
  const toast = useToast()
  const p = data.profile

  const [values, setValues] = useState<Record<FieldName, string>>({
    age: p ? String(p.age) : '',
    feet: p ? String(Math.floor(p.heightIn / 12)) : '',
    inches: p ? String(Math.round(p.heightIn % 12)) : '',
    weight: currentWeight ? String(currentWeight) : '',
  })
  const [sex, setSex] = useState<Sex | null>(p?.sex ?? null)
  const [activity, setActivity] = useState<Activity>(p?.activity ?? 'moderate')
  const [goal, setGoal] = useState<Goal | null>(p?.goal ?? null)
  const [errors, setErrors] = useState<Partial<Record<FieldName | 'sex' | 'goal', string | null>>>({})
  const [saving, setSaving] = useState(false)

  const field = (name: FieldName) => ({
    value: values[name],
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      setValues((v) => ({ ...v, [name]: e.target.value }))
      if (errors[name]) setErrors((er) => ({ ...er, [name]: check(name, e.target.value) }))
    },
    onBlur: () => setErrors((er) => ({ ...er, [name]: check(name, values[name]) })),
    error: errors[name],
  })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found = {
      age: check('age', values.age),
      feet: check('feet', values.feet),
      inches: check('inches', values.inches),
      weight: check('weight', values.weight),
      sex: sex ? null : 'Choose one.',
      goal: goal ? null : 'Choose one.',
    }
    setErrors(found)
    if (Object.values(found).some(Boolean) || !sex || !goal) return

    setSaving(true)
    try {
      const heightIn = Number(values.feet) * 12 + (Number(values.inches) || 0)
      const weight = Math.round(Number(values.weight) * 10) / 10
      await saveProfile({ age: Math.round(Number(values.age)), sex, heightIn, activity, goal }, weight)
      toast(p ? 'Saved. Your targets are updated.' : 'Saved. Your daily targets are ready.')
    } catch {
      toast("Couldn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="card" onSubmit={submit} noValidate aria-labelledby="profile-title">
      <h2 id="profile-title" className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
        Your details
      </h2>

      <div className="field-row">
        <TextField id="age" label="Age" inputMode="numeric" autoComplete="off" suffix="years" {...field('age')} />
        <TextField id="weight" label="Weight" inputMode="decimal" autoComplete="off" suffix="lb" {...field('weight')} />
      </div>

      <div className="field-row">
        <TextField id="feet" label="Height (feet)" inputMode="numeric" autoComplete="off" suffix="ft" {...field('feet')} />
        <TextField id="inches" label="Height (inches)" inputMode="numeric" autoComplete="off" suffix="in" {...field('inches')} />
      </div>

      <Segmented<Sex>
        name="sex"
        legend="Sex (used by the calorie formula)"
        value={sex}
        options={[
          { value: 'female', label: 'Female' },
          { value: 'male', label: 'Male' },
        ]}
        onChange={(v) => {
          setSex(v)
          setErrors((er) => ({ ...er, sex: null }))
        }}
      />
      {errors.sex && <p className="field-error field-error-tight">{errors.sex}</p>}

      <div className="field">
        <label htmlFor="activity">Activity level</label>
        <select
          id="activity"
          className="select"
          value={activity}
          aria-describedby="activity-hint"
          onChange={(e) => setActivity(e.target.value as Activity)}
        >
          {Object.entries(ACTIVITY).map(([key, a]) => (
            <option key={key} value={key}>
              {a.label}
            </option>
          ))}
        </select>
        <p id="activity-hint" className="field-hint">
          {ACTIVITY[activity].hint}
        </p>
      </div>

      <Segmented<Goal>
        name="goal"
        legend="Goal"
        value={goal}
        options={Object.entries(GOALS).map(([key, g]) => ({ value: key as Goal, label: g.label }))}
        onChange={(v) => {
          setGoal(v)
          setErrors((er) => ({ ...er, goal: null }))
        }}
      />
      {errors.goal && <p className="field-error field-error-tight">{errors.goal}</p>}
      {goal && <p className="field-hint field-error-tight">{GOALS[goal].hint}</p>}

      <button type="submit" className="btn btn-primary btn-block" disabled={saving} style={{ marginTop: 'var(--space-3)' }}>
        {saving ? 'Saving…' : 'Save details'}
      </button>
    </form>
  )
}
