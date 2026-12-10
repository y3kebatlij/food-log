import { useState, type FormEvent } from 'react'
import { TextField } from '../components/Fields'
import { useToast } from '../components/Toast'
import { ApiError, checkConnection } from '../lib/api'
import { useStore } from '../lib/store'

// The private passcode that lets this app use your food-log-api Worker (meal lookups).
// Saved on this phone only.
export function ConnectionCard() {
  const { data, setPasscode } = useStore()
  const toast = useToast()
  const [text, setText] = useState(data.passcode)
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const passcode = text.trim()
    if (!passcode) {
      setStatus({ ok: false, message: 'Enter your passcode.' })
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      if (passcode !== data.passcode) await setPasscode(passcode)
      await checkConnection(passcode)
      setStatus({ ok: true, message: 'Connected. Meal lookups are ready.' })
      toast('Connected')
    } catch (err) {
      setStatus({ ok: false, message: err instanceof ApiError ? err.message : "Couldn't save. Try again." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={submit} noValidate aria-labelledby="connection-title">
      <h2 id="connection-title" className="card-title">
        Meal lookups
      </h2>
      <p className="meta" style={{ marginBottom: 'var(--space-3)' }}>
        Your private passcode lets the app look up meals. It's saved on this phone only.
      </p>
      <TextField
        id="passcode"
        label="Passcode"
        type="password"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={status && !status.ok ? status.message : null}
        hint={status?.ok ? status.message : data.passcode ? 'Saved' : undefined}
      />
      <button type="submit" className="btn btn-secondary btn-block" disabled={busy}>
        {busy ? 'Checking…' : 'Save and test'}
      </button>
    </form>
  )
}
