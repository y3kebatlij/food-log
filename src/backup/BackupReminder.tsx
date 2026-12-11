import { Icon } from '../components/Icon'
import { daysSince, REMINDER_DAYS } from '../lib/backup'
import { useStore } from '../lib/store'
import { useBackupNow } from './useBackupNow'

// Story 8: a gentle nudge on Today when there has been no backup for a week.
// "Later" hides it for a day.
export function BackupReminder() {
  const { data, snoozeBackup } = useStore()
  const { backUp, busy } = useBackupNow()

  if (!data.profile) return null // nothing worth backing up yet
  if (data.backupSnoozedUntil && new Date(data.backupSnoozedUntil).getTime() > Date.now()) return null
  const days = daysSince(data.lastBackupAt ?? data.firstUsedAt)
  if (days === null || days < REMINDER_DAYS) return null

  const text = data.lastBackupAt ? `No backup in ${days} days.` : "You haven't backed up yet."

  return (
    <section className="card reminder" aria-labelledby="reminder-title">
      <div className="reminder-head">
        <span className="reminder-icon" aria-hidden="true">
          <Icon name="download" size={20} />
        </span>
        <div>
          <h2 id="reminder-title" className="reminder-title">
            {text}
          </h2>
          <p className="meta">Your log is only on this phone. A backup keeps it safe.</p>
        </div>
      </div>
      <div className="reminder-actions">
        <button type="button" className="btn btn-primary" onClick={backUp} disabled={busy}>
          {busy ? 'Preparing…' : 'Back up now'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => snoozeBackup().catch(console.error)}>
          Later
        </button>
      </div>
    </section>
  )
}
