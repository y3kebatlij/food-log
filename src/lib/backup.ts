// Story 8: backup (JSON, restorable) and spreadsheet (CSV, for reading) of everything on the phone.
// The passcode is never included: backups may be saved to iCloud, and it is a secret.

import { getAll, kvGet, replaceAll, todayKey } from './db'
import { nutrientOf, type Entry } from './entries'
import type { Profile, TargetOverrides } from './goals'
import type { NutrientKey } from './nutrients'
import type { WeightEntry } from './store'

export interface Backup {
  app: 'food-log'
  version: 1
  exportedAt: string
  data: {
    profile: Profile | null
    overrides: TargetOverrides
    hidden: NutrientKey[]
    bowlCups?: number // since Sprint 2
    weights: WeightEntry[]
    entries: Entry[]
  }
}

export async function buildBackup(): Promise<Backup> {
  const [profile, overrides, hidden, bowlCups, weights, entries] = await Promise.all([
    kvGet<Profile>('profile'),
    kvGet<TargetOverrides>('overrides'),
    kvGet<NutrientKey[]>('hidden'),
    kvGet<number>('bowlCups'),
    getAll<WeightEntry>('weights'),
    getAll<Entry>('entries'),
  ])
  return {
    app: 'food-log',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      profile: profile ?? null,
      overrides: overrides ?? {},
      hidden: hidden ?? [],
      bowlCups,
      weights: weights.sort((a, b) => a.date.localeCompare(b.date)),
      entries: entries.sort((a, b) => a.loggedAt.localeCompare(b.loggedAt)),
    },
  }
}

// ---------- CSV ----------

const CSV_NUTRIENTS: { key: NutrientKey; header: string }[] = [
  { key: 'calories', header: 'calories_kcal' },
  { key: 'protein', header: 'protein_g' },
  { key: 'fiber', header: 'fiber_g' },
  { key: 'carbs', header: 'carbs_g' },
  { key: 'fat', header: 'fat_g' },
  { key: 'saturatedFat', header: 'saturated_fat_g' },
  { key: 'sodium', header: 'sodium_mg' },
  { key: 'addedSugars', header: 'added_sugars_g' },
  { key: 'vitaminD', header: 'vitamin_d_ug' },
  { key: 'calcium', header: 'calcium_mg' },
  { key: 'iron', header: 'iron_mg' },
  { key: 'potassium', header: 'potassium_mg' },
]

const cell = (v: string | number | null): string => {
  if (v === null) return '' // USDA had no value: blank, never 0
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// One row per logged food, nutrients worked out for the amount eaten.
export function toCsv(entries: Entry[]): string {
  const header = ['date', 'meal', 'food', 'amount', 'grams', 'usda_match', ...CSV_NUTRIENTS.map((n) => n.header)]
  const rows = entries.map((e) => [
    e.date,
    e.meal,
    e.name,
    e.amount,
    Math.round(e.grams * 10) / 10,
    e.usdaDescription,
    ...CSV_NUTRIENTS.map((n) => {
      const v = nutrientOf(e, n.key)
      return v === null ? null : Math.round(v * 10) / 10
    }),
  ])
  // Excel on Windows needs CRLF line ends and a BOM to read UTF-8 (µ, accents) correctly.
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

// ---------- Export: Share sheet on iPhone, downloads elsewhere ----------

export type ExportResult = 'shared' | 'downloaded' | 'cancelled'

export async function exportFiles(backup: Backup): Promise<ExportResult> {
  const day = todayKey(new Date(backup.exportedAt)) // the phone's local date, not UTC
  const json = new File([JSON.stringify(backup, null, 2)], `food-log-backup-${day}.json`, { type: 'application/json' })
  const csv = new File([toCsv(backup.data.entries)], `food-log-export-${day}.csv`, { type: 'text/csv' })
  const files = [json, csv]

  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: 'Food Log backup' })
      return 'shared'
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled'
      // Sharing failed for another reason: fall through to downloads.
    }
  }
  for (const file of files) download(file)
  return 'downloaded'
}

function download(file: File): void {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// ---------- Import ----------

export class BackupError extends Error {}

export async function readBackup(file: File): Promise<Backup> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    throw new BackupError("This isn't a Food Log backup file. Choose the .json file from Export.")
  }
  const b = parsed as Partial<Backup>
  const d = b?.data
  const looksRight =
    b?.app === 'food-log' &&
    b.version === 1 &&
    d &&
    Array.isArray(d.entries) &&
    Array.isArray(d.weights) &&
    d.entries.every((e) => e && typeof e.id === 'string' && typeof e.date === 'string' && typeof e.grams === 'number' && e.per100g) &&
    d.weights.every((w) => w && typeof w.date === 'string' && typeof w.lb === 'number' && Number.isFinite(w.lb))
  if (!looksRight) throw new BackupError("This isn't a Food Log backup file. Choose the .json file from Export.")
  return b as Backup
}

export async function restoreBackup(backup: Backup): Promise<void> {
  const d = backup.data
  await replaceAll(
    { profile: d.profile, overrides: d.overrides ?? {}, hidden: d.hidden ?? [], bowlCups: d.bowlCups, lastBackupAt: backup.exportedAt, firstUsedAt: backup.exportedAt },
    d.weights,
    d.entries,
    // Backups from before Sprint 2 have no bowl size: keep the one on the phone.
    d.bowlCups === undefined ? ['passcode', 'bowlCups'] : ['passcode'],
  )
}

// ---------- Reminder (7 days without a backup) ----------

export const REMINDER_DAYS = 7

export function daysSince(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null
  return Math.floor((now - new Date(iso).getTime()) / 86_400_000)
}
