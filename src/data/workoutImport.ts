// Brings workouts in from a spreadsheet with one row per piece:
//   Date | Workout | Type | Set
// Rows with the same date and workout name become one workout, in sheet order.
// Type is Warm up, Set or Cool down; Dryland or Weights is a set tagged
// Weights. A row with no workout name only adds the piece to Saved pieces. Pieces whose text is already saved are reused, and a
// workout that already exists (same name and date) is skipped, so importing the
// same file twice makes no copies.

import type { Sheet } from '../lib/xlsxGrid'
import { newId, today } from './actions'
import type { AppData, BlockKind } from './types'
import { liveBlocks, liveWorkouts, type BlockDraft, type WorkoutDraft } from './workouts'

export interface ImportPiece {
  kind: BlockKind
  text: string
  // Tags the Type column asked for, such as Weights for a "Dryland" row.
  tags?: string[]
}

export interface ImportWorkout {
  name: string
  date: string | null
  pieces: ImportPiece[]
}

export interface WorkoutImport {
  workouts: ImportWorkout[]
  // Pieces from rows with no workout name.
  loose: ImportPiece[]
  // Workouts already in the app, left alone.
  existing: number
  newPieces: number
  reusedPieces: number
}

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '')
export const pieceKey = (kind: BlockKind, text: string) => `${kind}|${text.trim().replace(/\s+/g, ' ').toLowerCase()}`

export function parseKind(value: unknown): BlockKind {
  const t = norm(value)
  if (t.startsWith('warmup') || t === 'warm') return 'warmup'
  if (t.startsWith('cooldown') || t.startsWith('warmdown') || t === 'cool') return 'cooldown'
  return 'set'
}

// A Type of Weights, Dryland, Lift or Strength tags the piece as Weights even
// when its text names no exercise the app knows.
export function typeTags(value: unknown): string[] {
  return /weight|dryland|lift|strength|gym|plyo/.test(norm(value)) ? ['Weights'] : []
}

// Accepts 2026-11-16, 11/16/2026, 11/16/26 or an Excel date number.
export function parseDate(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const t = String(value).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t)
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  }
  return null
}

const text = (v: unknown) =>
  String(v ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .trim()

export function readWorkoutWorkbook(sheets: Sheet[], data: AppData): WorkoutImport {
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(sheet.rows.length, 10); r++) {
      const row = sheet.rows[r] ?? []
      const col = (word: string) => row.findIndex((v) => norm(v) === word)
      const typeCol = col('type')
      const setCol = [col('set'), col('text'), col('piece')].find((c) => c >= 0) ?? -1
      if (typeCol < 0 || setCol < 0) continue
      const dateCol = col('date')
      const nameCol = [col('workout'), col('name')].find((c) => c >= 0) ?? -1
      return plan(sheet, r, { typeCol, setCol, dateCol, nameCol }, data)
    }
  }
  throw new Error('No sheet with “Type” and “Set” columns was found. Use the Import tab layout: Date, Workout, Type, Set.')
}

function plan(sheet: Sheet, headerRow: number, cols: Record<'typeCol' | 'setCol' | 'dateCol' | 'nameCol', number>, data: AppData): WorkoutImport {
  const workouts: ImportWorkout[] = []
  const loose: ImportPiece[] = []
  const byKey = new Map<string, ImportWorkout>()
  for (let r = headerRow + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? []
    const body = text(row[cols.setCol])
    if (!body) continue
    const tags = typeTags(row[cols.typeCol])
    const piece: ImportPiece = { kind: parseKind(row[cols.typeCol]), text: body, ...(tags.length ? { tags } : {}) }
    const name = cols.nameCol >= 0 ? text(row[cols.nameCol]) : ''
    if (!name) {
      loose.push(piece)
      continue
    }
    const date = cols.dateCol >= 0 ? parseDate(row[cols.dateCol]) : null
    const key = `${date ?? ''}|${name.toLowerCase()}`
    let workout = byKey.get(key)
    if (!workout) {
      workout = { name, date, pieces: [] }
      byKey.set(key, workout)
      workouts.push(workout)
    }
    workout.pieces.push(piece)
  }

  const have = new Set(liveWorkouts(data).map((w) => `${w.date ?? ''}|${w.name.trim().toLowerCase()}`))
  const fresh = workouts.filter((w) => !have.has(`${w.date ?? ''}|${w.name.toLowerCase()}`))
  const saved = new Set(liveBlocks(data).map((b) => pieceKey(b.kind, b.text)))
  const keys = new Set([...fresh.flatMap((w) => placed(w.pieces)), ...loose].map((p) => pieceKey(p.kind, p.text)))
  const newPieces = [...keys].filter((k) => !saved.has(k)).length
  return { workouts: fresh, loose, existing: workouts.length - fresh.length, newPieces, reusedPieces: keys.size - newPieces }
}

// A workout holds one warm up and one cool down; any extras become sets.
function arrange(pieces: ImportPiece[]): { warmup: ImportPiece | null; sets: ImportPiece[]; cooldown: ImportPiece | null } {
  let warmup: ImportPiece | null = null
  let cooldown: ImportPiece | null = null
  const sets: ImportPiece[] = []
  for (const p of pieces) {
    if (p.kind === 'warmup' && !warmup && sets.length === 0) warmup = p
    else if (p.kind === 'cooldown' && !cooldown) cooldown = p
    else sets.push(p)
  }
  return { warmup, sets: sets.map((s) => ({ ...s, kind: 'set' as const })), cooldown }
}

function placed(pieces: ImportPiece[]): ImportPiece[] {
  const { warmup, sets, cooldown } = arrange(pieces)
  return [warmup, ...sets, cooldown].filter((p): p is ImportPiece => Boolean(p))
}

export const applyWorkoutImport =
  (imp: WorkoutImport) =>
  (data: AppData): AppData => {
    const now = Date.now()
    const ids = new Map(liveBlocks(data).map((b) => [pieceKey(b.kind, b.text), b.id]))
    const blocks: BlockDraft[] = []
    const blockFor = (p: ImportPiece, on: string | null) => {
      const key = pieceKey(p.kind, p.text)
      let id = ids.get(key)
      if (!id) {
        id = newId()
        ids.set(key, id)
        blocks.push({ id, kind: p.kind, text: p.text, addedTags: p.tags ?? [], removedTags: [], createdOn: on ?? today() })
      }
      return id
    }
    const workouts: WorkoutDraft[] = imp.workouts.map((w) => {
      const { warmup, sets, cooldown } = arrange(w.pieces)
      return {
        id: newId(),
        name: w.name,
        date: w.date,
        warmupId: warmup ? blockFor(warmup, w.date) : null,
        setIds: sets.map((s) => blockFor(s, w.date)),
        cooldownId: cooldown ? blockFor(cooldown, w.date) : null,
      }
    })
    for (const p of imp.loose) blockFor(p, null)
    return {
      ...data,
      blocks: [...data.blocks, ...blocks.map((b) => ({ ...b, updatedAt: now }))],
      workouts: [...data.workouts, ...workouts.map((w) => ({ ...w, updatedAt: now }))],
    }
  }
