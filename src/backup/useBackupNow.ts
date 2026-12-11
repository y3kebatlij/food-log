import { useCallback, useState } from 'react'
import { useToast } from '../components/Toast'
import { buildBackup, exportFiles } from '../lib/backup'
import { useStore } from '../lib/store'

// "Back up now": builds the backup, opens the Share sheet (or downloads), and records the date.
// Shared by the Settings card and the reminder on Today.
export function useBackupNow() {
  const { markBackedUp } = useStore()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const backUp = useCallback(async () => {
    setBusy(true)
    try {
      const result = await exportFiles(await buildBackup())
      if (result === 'cancelled') {
        toast('Backup cancelled')
        return
      }
      await markBackedUp()
      toast(result === 'shared' ? 'Backup ready. Keep it somewhere safe.' : 'Backup downloaded')
    } catch (err) {
      console.error(err)
      toast("Couldn't make the backup. Try again.")
    } finally {
      setBusy(false)
    }
  }, [markBackedUp, toast])

  return { backUp, busy }
}

// "Today", "Yesterday", "3 days ago", "Dec 1".
export function whenLabel(iso: string, now = new Date()): string {
  const then = new Date(iso)
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(then)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: then.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}
