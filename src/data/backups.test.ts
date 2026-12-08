import { describe, expect, it } from 'vitest'
import { backupContents, expiredBackups, needsDailyBackup, parseBackup, restoreBackup, type BackupInfo } from './backups'
import { emptyData } from './localStore'
import { mergeData, withSwimmerDefaults } from './merge'

const at = (text: string) => new Date(text).getTime()
const swimmer = (id: string, firstName: string, updatedAt: number) =>
  withSwimmerDefaults({ id, updatedAt, firstName, lastName: 'Lopez' })
const backup = (createdAt: number, kind: BackupInfo['kind'] = 'daily'): BackupInfo => ({ id: `b${createdAt}`, name: '', kind, createdAt, by: '' })

describe('needsDailyBackup', () => {
  const data = { ...emptyData(), swimmers: [swimmer('s1', 'Ana', at('2026-12-07T15:00'))] }

  it('waits until the day with changes is over', () => {
    expect(needsDailyBackup(data, [], at('2026-12-07T23:59'))).toBe(false)
    expect(needsDailyBackup(data, [], at('2026-12-08T00:01'))).toBe(true)
  })

  it('skips days a backup already covers', () => {
    expect(needsDailyBackup(data, [backup(at('2026-12-07T18:00'), 'manual')], at('2026-12-09T08:00'))).toBe(false)
    expect(needsDailyBackup(data, [backup(at('2026-12-07T12:00'))], at('2026-12-09T08:00'))).toBe(true)
  })

  it("still backs up yesterday's changes when today has changes too", () => {
    const both = { ...data, swimmers: [...data.swimmers, swimmer('s2', 'Bea', at('2026-12-08T09:00'))] }
    expect(needsDailyBackup(both, [backup(at('2026-12-06T23:00'))], at('2026-12-08T10:00'))).toBe(true)
  })

  it('does nothing for a team with no edits', () => {
    expect(needsDailyBackup(emptyData(), [], at('2026-12-08T10:00'))).toBe(false)
  })
})

describe('expiredBackups', () => {
  it('only expires automatic backups past 90 days', () => {
    const now = at('2026-12-08T10:00')
    const old = now - 91 * 24 * 60 * 60 * 1000
    const list = [backup(old), backup(old + 1, 'manual'), backup(old + 2, 'before-restore'), backup(now - 1000)]
    expect(expiredBackups(list, now).map((b) => b.createdAt)).toEqual([old])
  })
})

describe('restoreBackup', () => {
  const then = at('2026-12-01T10:00')
  const now = at('2026-12-08T10:00')
  const saved = { ...emptyData(), swimmers: [swimmer('s1', 'Ana', then)] }
  const snapshot = parseBackup(backupContents(saved, 'daily', 'coach@example.com', then))

  // Ana renamed, Bea added after the backup.
  const current = {
    ...emptyData(),
    swimmers: [swimmer('s1', 'Anita', now - 5000), swimmer('s2', 'Bea', now - 4000)],
  }

  it('puts records back and deletes ones added since', () => {
    const restored = restoreBackup(current, snapshot, now)
    const live = restored.swimmers.filter((s) => !s.deleted)
    expect(live.map((s) => s.firstName)).toEqual(['Ana'])
    const bea = restored.swimmers.find((s) => s.id === 's2')!
    expect(bea.deleted).toBe(true)
    // Deleted swimmers keep no personal details.
    expect(bea.firstName).toBe('')
  })

  it('wins over older copies on other devices and in Drive', () => {
    const restored = restoreBackup(current, snapshot, now)
    const otherDevice = mergeData(current, restored)
    expect(otherDevice.swimmers.filter((s) => !s.deleted).map((s) => s.firstName)).toEqual(['Ana'])
    const drive = mergeData(restored, current)
    expect(drive.swimmers.filter((s) => !s.deleted).map((s) => s.firstName)).toEqual(['Ana'])
  })

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('{"version":1}')).toThrow()
  })
})
