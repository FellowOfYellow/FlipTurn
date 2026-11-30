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
