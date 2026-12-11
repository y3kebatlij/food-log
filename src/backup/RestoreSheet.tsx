import { Sheet } from '../components/Sheet'
import type { Backup } from '../lib/backup'

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

// Shows what is in the chosen file before anything is replaced.
export function RestoreSheet({ backup, onCancel, onConfirm }: { backup: Backup | null; onCancel: () => void; onConfirm: () => void }) {
  if (!backup) return null
  const { entries, weights, profile } = backup.data
  const days = new Set(entries.map((e) => e.date)).size

  return (
    <Sheet
      open
      onClose={onCancel}
      title="Restore this backup?"
      footer={
        <div className="stack-tight">
          <button type="button" className="btn btn-danger btn-block" onClick={onConfirm}>
            Replace data on this phone
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={onCancel}>
            Cancel
          </button>
        </div>
      }
    >
      <dl className="detail-list">
        <div>
          <dt className="meta">Backed up</dt>
          <dd>{dateTime(backup.exportedAt)}</dd>
        </div>
        <div>
          <dt className="meta">Foods logged</dt>
          <dd>
            {plural(entries.length, 'food')} over {plural(days, 'day')}
          </dd>
        </div>
        <div>
          <dt className="meta">Weigh-ins</dt>
          <dd>{plural(weights.length, 'weigh-in')}</dd>
        </div>
        <div>
          <dt className="meta">Profile and goals</dt>
          <dd>{profile ? 'Included' : 'Not set up in this backup'}</dd>
        </div>
      </dl>
      <p className="muted restore-warning">
        This replaces everything on this phone with the backup. Your passcode stays. You can undo right after.
      </p>
    </Sheet>
  )
}
