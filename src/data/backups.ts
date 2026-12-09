// Full copies of the team's data saved as JSON files in a Backups folder inside
// the team's Drive folder, so a bad day of edits can be undone.
//
// FlipTurn has no server, so nothing can run at midnight. Instead, whenever
// the app is open (on launch, after each save, and every 30 seconds while it
// stays open) it asks: was anything changed on an earlier day that the newest
// backup doesn't include yet? If so, that day is over and it saves a backup.

import { COLLECTIONS, mergeData } from './merge'
import type { AppData, Collection, SyncedRecord } from './types'

export type BackupKind = 'daily' | 'manual' | 'before-restore'

export interface BackupInfo {
  id: string
  name: string
  kind: BackupKind
  createdAt: number
  // Google account that saved it.
  by: string
}

export interface BackupFile {
  version: 1
  kind: BackupKind
  createdAt: number
  by: string
  data: AppData
}

export const BACKUP_FOLDER = 'Backups'
// Automatic backups older than this go to Drive's trash. Ones a coach made by
// hand, or made before a restore, are kept until someone deletes them.
export const KEEP_DAILY_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000

export const BACKUP_LABELS: Record<BackupKind, string> = {
  daily: 'End of day',
  manual: 'Backed up by hand',
  'before-restore': 'Before a restore',
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

// Local calendar day, so "end of day" means the coach's own midnight.
export function localDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function backupFileName(kind: BackupKind, createdAt: number): string {
  const d = new Date(createdAt)
  const stamp = `${localDay(createdAt)} ${pad(d.getHours())}.${pad(d.getMinutes())}`
  return `FlipTurn backup ${stamp} (${BACKUP_LABELS[kind].toLowerCase()}).json`
}

// Every record's last-edit time, by any coach on any device.
function editTimes(data: AppData): number[] {
  return COLLECTIONS.flatMap((key) => ((data[key] ?? []) as SyncedRecord[]).map((r) => r.updatedAt))
}

// True when something changed before today that no backup covers yet.
export function needsDailyBackup(data: AppData, backups: BackupInfo[], now = Date.now()): boolean {
  const newest = Math.max(0, ...backups.map((b) => b.createdAt))
  const today = startOfDay(now)
  return editTimes(data).some((t) => t > newest && t < today)
}

// Automatic backups old enough to go to the trash.
export function expiredBackups(backups: BackupInfo[], now = Date.now()): BackupInfo[] {
  return backups.filter((b) => b.kind === 'daily' && b.createdAt < now - KEEP_DAILY_DAYS * DAY_MS)
}

export function backupContents(data: AppData, kind: BackupKind, by: string, createdAt: number): string {
  const file: BackupFile = { version: 1, kind, createdAt, by, data }
  return JSON.stringify(file)
}

export function parseBackup(text: string): Partial<AppData> {
  const file = JSON.parse(text) as Partial<BackupFile>
  if (!file.data || typeof file.data !== 'object') throw new Error("That file isn't a FlipTurn backup.")
  return file.data
}

// Turns the team's data back into what the backup held, in a way that sticks
// when it syncs. Copies merge record by record with the newest edit winning,
// so every restored record is stamped with now, and every record added since
// the backup is deleted with a now stamp too. That way the restore wins over
// the copies on other coaches' devices and in Drive.
export function restoreBackup(current: AppData, backup: Partial<AppData>, now = Date.now()): AppData {
  const result = { ...current }
  for (const key of COLLECTIONS) {
    const saved = backup[key] as SyncedRecord[] | undefined
    // A collection the backup doesn't have at all is left alone.
    if (!Array.isArray(saved)) continue
    const keep = new Set(saved.map((r) => r.id))
    const restored = saved.map((r) => ({ ...r, updatedAt: now }))
    const removed = ((current[key] ?? []) as SyncedRecord[])
      .filter((r) => !keep.has(r.id) && !r.deleted)
      .map((r) => ({ ...r, deleted: true, updatedAt: now }))
    const untouched = ((current[key] ?? []) as SyncedRecord[]).filter((r) => !keep.has(r.id) && r.deleted)
    Object.assign(result, { [key as Collection]: [...restored, ...removed, ...untouched] })
  }
  // Runs the usual clean-up, like scrubbing deleted swimmers' details.
  return mergeData(result, {})
}
