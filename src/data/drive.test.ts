import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveSwimmer } from './actions'
import { DriveClient, FILES, fileContents } from './drive'
import { BACKUP_NAME } from './sheetBackup'
import { emptyData } from './localStore'
import { mergeData, withSwimmerDefaults } from './merge'
import { deleteClosetRecord, saveClosetRecord } from './closet'

// A tiny in-memory Drive: one folder of named files, recording each upload.
function fakeDrive({ ownedByMe, files }: { ownedByMe: boolean; files: Record<string, string> }) {
  const store = new Map(Object.entries(files).map(([name, body], i) => [`id${i}`, { name, body, version: 1 }]))
  const uploads: string[] = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    const json = (body: unknown) => new Response(JSON.stringify(body))
    const text = init.body instanceof Blob ? await init.body.text() : String(init.body)
    if (u.pathname.endsWith('/files') && init.method === 'POST') {
      const id = `id${store.size}`
      const name = /"name":"([^"]+)"/.exec(text)![1]
      store.set(id, { name, body: '', version: 1 })
      uploads.push(`create ${name}`)
      return json({ id })
    }
    if (u.pathname.endsWith('/files')) {
      return json({ files: [...store].map(([id, f]) => ({ id, name: f.name, modifiedTime: String(f.version) })) })
    }
    const id = u.pathname.split('/').pop()!
    if (init.method === 'PATCH') {
      store.get(id)!.body = text
      store.get(id)!.version++
      uploads.push(`update ${store.get(id)!.name}`)
      return json({})
    }
    if (u.searchParams.get('fields') === 'ownedByMe') return json({ ownedByMe })
    return new Response(store.get(id)!.body)
  })
  vi.stubGlobal('fetch', fetchMock)
  // Another coach saving a file from their own device.
  const editByOtherCoach = (name: string, body: string) => {
    const file = [...store.values()].find((f) => f.name === name)!
    file.body = body
    file.version++
  }
  return { uploads, fetchMock, editByOtherCoach }
}

afterEach(() => vi.unstubAllGlobals())

function allFiles(data = emptyData()) {
  return {
    ...Object.fromEntries(Object.keys(FILES).map((name) => [name, fileContents(data, name)])),
    [BACKUP_NAME]: '',
  }
}

describe('DriveClient', () => {
  it('uploads only the files that changed', async () => {
    const { uploads } = fakeDrive({ ownedByMe: true, files: allFiles() })
    const drive = new DriveClient('token')
    expect(await drive.openTeamFolder('folder')).toEqual([])
    const local = saveSwimmer(withSwimmerDefaults({ id: 's1', updatedAt: 0, firstName: 'Ana', lastName: 'Lopez' }))(emptyData())
    await drive.push(local)
    expect(uploads).toEqual(['update swimmers.json', `update ${BACKUP_NAME}`])
    uploads.length = 0
    await drive.push(local)
    expect(uploads).toEqual([])
  })

  it("reports files an assistant coach can't see and never creates them", async () => {
    const files = allFiles()
    delete (files as Record<string, string>)['photos.json']
    const { uploads } = fakeDrive({ ownedByMe: false, files })
    const drive = new DriveClient('token')
    expect(await drive.openTeamFolder('folder')).toEqual(['photos.json'])
    await drive.push(emptyData())
    expect(uploads.some((u) => u.startsWith('create'))).toBe(false)
  })

  it('lets the owner add files that an older version did not create', async () => {
    const { uploads } = fakeDrive({ ownedByMe: true, files: { 'team.json': fileContents(emptyData(), 'team.json') } })
    const drive = new DriveClient('token')
    expect(await drive.openTeamFolder('folder')).toEqual([])
    await drive.push(emptyData())
    expect(uploads).toContain('create coaches.json')
    expect(uploads).toContain('create photos.json')
    expect(uploads).toContain('create workouts.json')
  })
  it('reads an empty competitions file left by an older version', async () => {
    fakeDrive({ ownedByMe: true, files: { ...allFiles(), 'competitions.json': '{"version":1}' } })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    expect((await drive.pull()).competitions).toBeUndefined()
  })

  it('reads an empty workouts file left by an older version', async () => {
    fakeDrive({ ownedByMe: true, files: { ...allFiles(), 'workouts.json': '{"version":1}' } })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    const pulled = await drive.pull()
    expect(pulled.workouts).toBeUndefined()
    expect(pulled.blocks).toBeUndefined()
  })

  it('creates the backup sheet for the owner, and only rewrites it when data changes', async () => {
    const files = allFiles()
    delete (files as Record<string, string>)[BACKUP_NAME]
    const { uploads } = fakeDrive({ ownedByMe: true, files })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    await drive.push(emptyData())
    expect(uploads).toEqual([`create ${BACKUP_NAME}`])
    uploads.length = 0
    await drive.push(emptyData())
    expect(uploads).toEqual([])
    expect(drive.backupError).toBeNull()
  })

  it("never creates the backup sheet for an assistant coach", async () => {
    const files = allFiles()
    delete (files as Record<string, string>)[BACKUP_NAME]
    const { uploads } = fakeDrive({ ownedByMe: false, files })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    await drive.push(emptyData())
    expect(uploads).toEqual([])
  })

  it('keeps a supply deleted while a sync was still running', async () => {
    const item = { id: 'kick', name: 'Kickboard', quantity: 4, size: '', number: '', notes: '' }
    const saved = saveClosetRecord('supplies', item)(emptyData())
    fakeDrive({ ownedByMe: true, files: allFiles(saved) })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    // The sync starts from the copy that still has the item...
    const pushing = drive.push(saved)
    // ...and the coach deletes it before Drive answers.
    await new Promise((r) => setTimeout(r, 1))
    const afterDelete = deleteClosetRecord('supplies', 'kick')(saved)
    const pushed = await pushing
    expect(pushed.supplies[0].deleted).toBeFalsy()
    const local = mergeData(afterDelete, pushed)
    expect(local.supplies[0].deleted).toBe(true)
    // The next sync carries the delete to Drive, and it stays deleted there.
    const next = await drive.push(local)
    expect(next.supplies[0].deleted).toBe(true)
    expect((await drive.pull()).supplies?.[0].deleted).toBe(true)
  })
})

describe('hasRemoteChanges', () => {
  it('reports a change only when another coach saved a data file since the last pull', async () => {
    const { fetchMock, editByOtherCoach } = fakeDrive({ ownedByMe: false, files: allFiles() })
    const drive = new DriveClient('token')
    await drive.openTeamFolder('folder')
    await drive.pull()
    expect(await drive.hasRemoteChanges()).toBe(false)

    const calls = fetchMock.mock.calls.length
    expect(await drive.hasRemoteChanges()).toBe(false)
    // The check is a single listing, not a read of every file.
    expect(fetchMock.mock.calls.length).toBe(calls + 1)

    editByOtherCoach('swimmers.json', fileContents(emptyData(), 'swimmers.json'))
    expect(await drive.hasRemoteChanges()).toBe(true)
    await drive.pull()
    expect(await drive.hasRemoteChanges()).toBe(false)
  })
})

describe('DriveClient backups', () => {
  // Just enough of Drive for the Backups folder: folders, files and appProperties.
  function backupDrive(ownedByMe: boolean) {
    const files: { id: string; name: string; parent: string; mime: string; appProperties?: Record<string, string>; body: string }[] = []
    const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url)
      const json = (body: unknown) => new Response(JSON.stringify(body))
      const text = String(init.body ?? '')
      if (u.pathname.endsWith('/files') && init.method === 'POST') {
        const meta = JSON.parse(text.includes('--flipturn') ? text.split('\r\n')[3] : text)
        const id = `f${files.length}`
        const body = text.includes('--flipturn') ? text.split('\r\n')[7] : ''
        files.push({ id, name: meta.name, parent: meta.parents?.[0] ?? '', mime: meta.mimeType, appProperties: meta.appProperties, body })
        return json({ id })
      }
      if (u.pathname.endsWith('/files')) {
        const q = u.searchParams.get('q')!
        const parent = /'([^']+)' in parents/.exec(q)?.[1]
        const name = /name = '([^']+)'/.exec(q)?.[1]
        return json({
          files: files
            .filter((f) => (!parent || f.parent === parent) && (!name || f.name === name))
            .map((f) => ({ id: f.id, name: f.name, appProperties: f.appProperties, createdTime: '2026-12-08T00:00:00Z' })),
        })
      }
      if (u.searchParams.get('fields') === 'ownedByMe') return json({ ownedByMe })
      const id = u.pathname.split('/').pop()!
      return new Response(files.find((f) => f.id === id)!.body)
    })
    vi.stubGlobal('fetch', fetchMock)
    return files
  }

  it('saves backups in one Backups folder and reads them back', async () => {
    const files = backupDrive(true)
    const drive = new DriveClient('token')
    await drive.openTeamFolder('team')
    const data = saveSwimmer(withSwimmerDefaults({ id: 's1', updatedAt: 0, firstName: 'Ana', lastName: 'Lopez' }))(emptyData())
    await drive.saveBackup(data, 'manual', 'coach@example.com', 1000)
    await drive.saveBackup(data, 'daily', 'coach@example.com', 2000)
    expect(files.filter((f) => f.name === 'Backups')).toHaveLength(1)
    const list = await drive.listBackups()
    expect(list.map((b) => [b.kind, b.createdAt])).toEqual([['daily', 2000], ['manual', 1000]])
    const restored = await drive.readBackup(list[1].id)
    expect(restored.swimmers?.[0].firstName).toBe('Ana')
  })

  it("doesn't let an assistant coach make backups the owner can't see", async () => {
    const files = backupDrive(false)
    const drive = new DriveClient('token')
    await drive.openTeamFolder('team')
    await expect(drive.saveBackup(emptyData(), 'manual', 'a@example.com')).rejects.toThrow()
    expect(files).toHaveLength(0)
  })
})
