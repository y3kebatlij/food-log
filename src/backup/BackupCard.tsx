import { useRef, useState, type ChangeEvent } from 'react'
import { useToast } from '../components/Toast'
import { BackupError, buildBackup, readBackup, type Backup } from '../lib/backup'
import { useStore } from '../lib/store'
import { RestoreSheet } from './RestoreSheet'
import { useBackupNow, whenLabel } from './useBackupNow'

// Story 8: everything lives only on this phone, so back it up and restore it here.
export function BackupCard() {
  const { data, restore } = useStore()
  const toast = useToast()
  const { backUp, busy } = useBackupNow()
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Backup | null>(null)
  const [error, setError] = useState<string | null>(null)

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same file again still works
    if (!file) return
    setError(null)
    try {
      setPending(await readBackup(file))
    } catch (err) {
      setError(err instanceof BackupError ? err.message : "Couldn't read that file. Try again.")
    }
  }

  const confirmRestore = async () => {
    if (!pending) return
    const backup = pending
    setPending(null)
    try {
      const before = await buildBackup() // for Undo
      await restore(backup)
      toast('Backup restored', {
        label: 'Undo',
        run: () => {
          restore(before).catch(() => toast("Couldn't undo. Try again."))
        },
      })
    } catch (err) {
      console.error(err)
      setError("Couldn't restore. Nothing was changed. Try again.")
    }
  }

  return (
    <section className="card" aria-labelledby="backup-title">
      <h2 id="backup-title" className="card-title">
        Keep your log safe
      </h2>
      <p className="meta" style={{ marginBottom: 'var(--space-2)' }}>
        Your food log is saved only on this phone. Back it up to Files or iCloud Drive once a week.
      </p>
      <p className="backup-last">
        Last backup: <strong>{data.lastBackupAt ? whenLabel(data.lastBackupAt) : 'Never'}</strong>
      </p>
      <div className="stack-tight">
        <button type="button" className="btn btn-primary btn-block" onClick={backUp} disabled={busy}>
          {busy ? 'Preparing…' : 'Back up now'}
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => fileInput.current?.click()}>
          Restore from backup
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="Backup file to restore"
        onChange={chooseFile}
      />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <p className="meta backup-note">
        Backup makes two files: a .json file to restore from, and a .csv spreadsheet you can open in Excel or Numbers.
        Your passcode is never included.
      </p>
      <RestoreSheet backup={pending} onCancel={() => setPending(null)} onConfirm={confirmRestore} />
    </section>
  )
}
