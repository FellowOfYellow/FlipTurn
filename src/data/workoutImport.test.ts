import { describe, expect, it } from 'vitest'
import type { Sheet } from '../lib/xlsxGrid'
import { emptyData } from './localStore'
import { applyWorkoutImport, parseDate, parseKind, readWorkoutWorkbook, typeTags } from './workoutImport'
import { blockTags, liveBlocks, liveWorkouts, newBlock, workoutBlocks } from './workouts'

const sheet = (rows: (string | number | undefined)[][], name = 'Import'): Sheet => ({ name, rows, formulas: new Set() })

const file = sheet([
  ['Date', 'Workout', 'Type', 'Set', 'From tab'],
  ['2026-11-16', 'Intro free · Lane 1', 'Warm up', '200 free\n100 kick', '1116'],
  ['2026-11-16', 'Intro free · Lane 1', 'Set', '4x50 free\n\nfocus on breathing', '1116'],
  ['2026-11-16', 'Intro free · Lane 1', 'Cool down', '100 easy', '1116'],
  ['2026-11-16', 'Intro free · Lane 2', 'Warm up', '200 Free\n100 kick', '1116'],
  ['2026-11-16', 'Intro free · Lane 2', 'Set', '6x50 free', '1116'],
  ['2026-11-16', 'Intro free · Lane 2', 'Warm up', '50 skull', '1116'],
  ['', '', 'Set', 'Sharks and minnows', ''],
])

describe('workout import', () => {
  it('reads types and dates the way coaches write them', () => {
    expect(parseKind('Warm up')).toBe('warmup')
    expect(parseKind('warm-up')).toBe('warmup')
    expect(parseKind('Warm down')).toBe('cooldown')
    expect(parseKind('Cool Down')).toBe('cooldown')
    expect(parseKind('Main set')).toBe('set')
    expect(parseDate('2026-11-16')).toBe('2026-11-16')
    expect(parseDate('11/16/2026')).toBe('2026-11-16')
    expect(parseDate('1/5/27')).toBe('2027-01-05')
    expect(parseDate(46342)).toBe('2026-11-16')
    expect(parseDate('')).toBeNull()
  })

  it('groups rows into workouts and reuses pieces with the same text', () => {
    const plan = readWorkoutWorkbook([sheet([['notes']], 'Other'), file], emptyData())
    expect(plan.workouts.map((w) => w.name)).toEqual(['Intro free · Lane 1', 'Intro free · Lane 2'])
    expect(plan.loose).toEqual([{ kind: 'set', text: 'Sharks and minnows' }])
    // "200 Free\n100 kick" matches lane 1's warm up; lane 2's second warm up becomes a set.
    expect(plan.newPieces).toBe(6)

    const data = applyWorkoutImport(plan)(emptyData())
    expect(liveWorkouts(data)).toHaveLength(2)
    expect(liveBlocks(data)).toHaveLength(6)
    const [one, two] = liveWorkouts(data)
    const a = workoutBlocks(data, one)
    const b = workoutBlocks(data, two)
    expect(one.date).toBe('2026-11-16')
    expect(a.warmup?.text).toBe('200 free\n100 kick')
    expect(a.sets.map((s) => s.text)).toEqual(['4x50 free\n\nfocus on breathing'])
    expect(a.cooldown?.text).toBe('100 easy')
    expect(b.warmup?.id).toBe(a.warmup?.id)
    expect(b.sets.map((s) => [s.kind, s.text])).toEqual([
      ['set', '6x50 free'],
      ['set', '50 skull'],
    ])
    expect(b.cooldown).toBeNull()
  })

  it('tags Dryland and Weights rows as Weights sets', () => {
    expect(typeTags('Dryland')).toEqual(['Weights'])
    expect(typeTags('Weights')).toEqual(['Weights'])
    expect(typeTags('Set')).toEqual([])
    const plan = readWorkoutWorkbook(
      [
        sheet([
          ['Date', 'Workout', 'Type', 'Set'],
          ['2026-11-17', 'Tuesday', 'Dryland', 'Circuit A x3'],
          ['2026-11-17', 'Tuesday', 'Set', '3x10 lunges'],
        ]),
      ],
      emptyData(),
    )
    const data = applyWorkoutImport(plan)(emptyData())
    const { sets } = workoutBlocks(data, liveWorkouts(data)[0])
    expect(sets.map((s) => s.kind)).toEqual(['set', 'set'])
    expect(sets.map((s) => blockTags(s, []))).toEqual([['Weights'], ['Weights']])
  })

  it('makes no copies when the same file is imported again', () => {
    const once = applyWorkoutImport(readWorkoutWorkbook([file], emptyData()))(emptyData())
    const again = readWorkoutWorkbook([file], once)
    expect(again.workouts).toHaveLength(0)
    expect(again.existing).toBe(2)
    expect(again.newPieces).toBe(0)
    const twice = applyWorkoutImport(again)(once)
    expect(liveWorkouts(twice)).toHaveLength(2)
    expect(liveBlocks(twice)).toHaveLength(6)
  })

  it('reuses pieces the team already saved', () => {
    const start = { ...emptyData(), blocks: [{ ...newBlock('set', '6x50  FREE'), updatedAt: 1 }] }
    const plan = readWorkoutWorkbook([file], start)
    expect(plan.reusedPieces).toBe(1)
    const data = applyWorkoutImport(plan)(start)
    expect(liveBlocks(data)).toHaveLength(6)
  })

  it('explains the layout when no sheet has the columns', () => {
    expect(() => readWorkoutWorkbook([sheet([['Name', 'Grade']])], emptyData())).toThrow(/Type.*Set/)
  })
})
