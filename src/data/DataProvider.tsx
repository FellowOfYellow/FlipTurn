import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { claimCoachProfile } from './actions'
import { expiredBackups, needsDailyBackup, restoreBackup, type BackupInfo, type BackupKind } from './backups'
import { DriveClient, DriveError, type DriveUser } from './drive'
import {
  forgetToken,
  googleClientId,
  isNativeApp,
  preloadGoogle,
  requestAccessToken,
  revokeToken,
  silentToken,
  type AccessToken,
} from './google'
import { clearLocal, emptyData, loadLocal, saveLocal } from './localStore'
import { mergeData, sameData } from './merge'
import { pickTeamFiles, pickTeamFolder } from './picker'
import type { AppData } from './types'

export type SyncStatus =
  | 'local-only' // no Google client ID configured yet
  | 'signed-out'
  | 'connecting'
  | 'choose-team' // signed in, but no FlipTurn folder yet: start one or join one
  | 'syncing'
  | 'synced'
  | 'error'

interface DataContextValue {
  data: AppData
  update: (change: (data: AppData) => AppData) => void
  status: SyncStatus
  error: string | null
  folderId: string | null
  user: DriveUser | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  forgetDevice: () => void
  startNewTeam: () => Promise<void>
  joinTeam: () => Promise<void>
  backups: BackupState
}

export interface BackupState {
  // null until the list has been read from Drive.
  list: BackupInfo[] | null
  // Only the coach who owns the team folder can make and restore backups.
  canManage: boolean
  busy: 'backing-up' | 'restoring' | null
  error: string | null
  refresh: () => Promise<void>
  backUpNow: () => Promise<boolean>
  restore: (id: string, backUpFirst: boolean) => Promise<boolean>
}

const DataContext = createContext<DataContextValue | null>(null)

const SAVE_DELAY_MS = 1500
// How often an open app checks Drive for other coaches' changes.
const POLL_MS = 30_000
const SIGNED_IN_KEY = 'flipturn.signedIn'
const FOLDER_KEY = 'flipturn.folderId'
// The Google account whose team data is saved on this device. Data entered
// before anyone signed in has no owner and moves into the first account.
const OWNER_KEY = 'flipturn.owner'

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeKey(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage blocked; the coach just picks the folder again next time.
  }
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(loadLocal)
  const [status, setStatus] = useState<SyncStatus>(googleClientId ? 'signed-out' : 'local-only')
  const [error, setError] = useState<string | null>(null)
  const [folderId, setFolderId] = useState<string | null>(null)
  const [user, setUser] = useState<DriveUser | null>(null)
  const [backupList, setBackupList] = useState<BackupInfo[] | null>(null)
  const [canManageBackups, setCanManageBackups] = useState(false)
  const [backupBusy, setBackupBusy] = useState<BackupState['busy']>(null)
  const [backupError, setBackupError] = useState<string | null>(null)
  const backupListRef = useRef<BackupInfo[] | null>(null)
  const backupWorking = useRef(false)

  const dataRef = useRef(data)
  const tokenRef = useRef<AccessToken | null>(null)
  const driveRef = useRef<DriveClient | null>(null)
  const userRef = useRef<DriveUser | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const syncing = useRef(false)
  // Set when a sync is asked for while one is already running, so the edits
  // that triggered it get their own pass instead of waiting for the next one.
  const syncAgain = useRef(false)
  const retried401 = useRef(false)
  const syncRef = useRef<() => Promise<void>>(async () => {})
  const statusRef = useRef(status)
  useEffect(() => {
    statusRef.current = status
  }, [status])

  // Makes sure there's a token that lasts at least another minute, renewing it
  // without showing anything when possible. False means the coach has to tap.
  const ensureToken = useCallback(async (): Promise<boolean> => {
    const current = tokenRef.current
    if (current && current.expiresAt > Date.now() + 60_000) return true
    const fresh = await silentToken()
    if (!fresh) return false
    tokenRef.current = fresh
    driveRef.current?.setToken(fresh.value)
    return true
  }, [])

  const replaceData = useCallback((next: AppData) => {
    dataRef.current = next
    setData(next)
    saveLocal(next)
  }, [])

  const applyMerged = useCallback(
    (merged: AppData) => {
      if (!sameData(merged, dataRef.current)) replaceData(merged)
    },
    [replaceData],
  )

  const sync = useCallback(async () => {
    const drive = driveRef.current
    if (!drive?.folderId) return
    if (syncing.current) {
      syncAgain.current = true
      return
    }
    syncing.current = true
    if (!(await ensureToken())) {
      // Couldn't renew quietly; ask the coach to tap Reconnect.
      syncing.current = false
      setStatus('signed-out')
      return
    }
    setStatus('syncing')
    let retry = false
    try {
      do {
        syncAgain.current = false
        const pushed = await drive.push(dataRef.current)
        // Signed out or switched accounts while this was saving: drop it.
        if (driveRef.current !== drive) return
        // The coach may have edited (or deleted) something while Drive was
        // being read and written. Merge instead of replacing, so those newer
        // local edits win over the copy that was just pushed.
        applyMerged(mergeData(dataRef.current, pushed))
      } while (syncAgain.current)
      setStatus('synced')
      setError(null)
    } catch (e) {
      if (driveRef.current !== drive) return
      if (e instanceof DriveError && e.status === 401) {
        // Google turned the token down early (for example, access was removed).
        // Try one quiet renewal before asking the coach.
        tokenRef.current = null
        forgetToken()
        retry = !retried401.current && (await ensureToken())
        retried401.current = retry
        if (!retry) setStatus('signed-out')
      } else {
        setStatus('error')
        setError(navigator.onLine ? (e as Error).message : 'Offline. Changes are saved on this device and will sync later.')
      }
    } finally {
      syncing.current = false
    }
    if (retry) void syncRef.current()
    else retried401.current = false
  }, [applyMerged, ensureToken])
  useEffect(() => {
    syncRef.current = sync
  }, [sync])

  const setBackups = useCallback((list: BackupInfo[] | null) => {
    backupListRef.current = list
    setBackupList(list)
  }, [])

  const refreshBackups = useCallback(async () => {
    const drive = driveRef.current
    if (!drive?.folderId || !drive.isOwner || !(await ensureToken())) return
    try {
      const list = await drive.listBackups()
      if (driveRef.current === drive) setBackups(list)
    } catch (e) {
      setBackupError((e as Error).message)
    }
  }, [ensureToken, setBackups])

  const saveBackup = useCallback(
    async (drive: DriveClient, kind: BackupKind) => {
      const info = await drive.saveBackup(dataRef.current, kind, userRef.current?.email ?? '')
      if (driveRef.current === drive) setBackups([info, ...(backupListRef.current ?? [])])
    },
    [setBackups],
  )

  // The end-of-day backup. There's no server to run it at midnight, so this
  // runs whenever the app is open and in sync, and saves a backup once a day
  // with changes is over. Cheap when there's nothing to do: the list of
  // backups is read from Drive once, then kept up to date here.
  const autoBackup = useCallback(async () => {
    const drive = driveRef.current
    if (!drive?.folderId || !drive.isOwner || backupWorking.current || statusRef.current !== 'synced') return
    backupWorking.current = true
    try {
      if (!backupListRef.current) {
        const list = await drive.listBackups()
        if (driveRef.current !== drive) return
        setBackups(list)
      }
      if (!needsDailyBackup(dataRef.current, backupListRef.current ?? [])) return
      if (!(await ensureToken())) return
      await saveBackup(drive, 'daily')
      const old = expiredBackups(backupListRef.current ?? [])
      for (const b of old) await drive.trashBackup(b.id)
      if (old.length > 0 && driveRef.current === drive) setBackups((backupListRef.current ?? []).filter((b) => !old.includes(b)))
      setBackupError(null)
    } catch (e) {
      // Tried again on the next check.
      setBackupError(`The automatic backup didn't save: ${(e as Error).message}`)
    } finally {
      backupWorking.current = false
    }
  }, [ensureToken, saveBackup, setBackups])

  const backUpNow = useCallback(async (): Promise<boolean> => {
    const drive = driveRef.current
    if (!drive?.folderId || !drive.isOwner || backupWorking.current) return false
    backupWorking.current = true
    setBackupBusy('backing-up')
    setBackupError(null)
    try {
      if (!(await ensureToken())) throw new Error('Reconnect to Google Drive first.')
      await saveBackup(drive, 'manual')
      return true
    } catch (e) {
      setBackupError(`Couldn't save the backup: ${(e as Error).message}`)
      return false
    } finally {
      backupWorking.current = false
      setBackupBusy(null)
    }
  }, [ensureToken, saveBackup])

  // Replaces the team's data with a backup, optionally backing up what's
  // there now first. If that first backup fails, nothing is restored.
  const restore = useCallback(
    async (id: string, backUpFirst: boolean): Promise<boolean> => {
      const drive = driveRef.current
      if (!drive?.folderId || !drive.isOwner || backupWorking.current) return false
      backupWorking.current = true
      setBackupBusy('restoring')
      setBackupError(null)
      try {
        if (!(await ensureToken())) throw new Error('Reconnect to Google Drive first.')
        if (backUpFirst) await saveBackup(drive, 'before-restore')
        const saved = await drive.readBackup(id)
        if (driveRef.current !== drive) return false
        window.clearTimeout(saveTimer.current)
        replaceData(restoreBackup(dataRef.current, saved))
        await syncRef.current()
        return true
      } catch (e) {
        setBackupError(`Couldn't restore the backup: ${(e as Error).message}`)
        return false
      } finally {
        backupWorking.current = false
        setBackupBusy(null)
      }
    },
    [ensureToken, replaceData, saveBackup],
  )

  const update = useCallback(
    (change: (data: AppData) => AppData) => {
      replaceData(change(dataRef.current))
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = undefined
        void sync()
      }, SAVE_DELAY_MS)
    },
    [replaceData, sync],
  )

  // Once a team folder is open: load it, link this Google account to a coach
  // profile, and save.
  const finishConnecting = useCallback(
    async (folder: string, remote: Partial<AppData>, replaceLocal: boolean) => {
      writeKey(FOLDER_KEY, folder)
      setFolderId(folder)
      const base = replaceLocal ? emptyData() : dataRef.current
      const merged = mergeData(base, remote)
      replaceData(userRef.current ? claimCoachProfile(userRef.current)(merged) : merged)
      await sync()
    },
    [replaceData, sync],
  )

  // Connects with a token from a tap (signIn) or a quiet renewal (resume).
  const connect = useCallback(async (getToken: () => Promise<AccessToken | null>) => {
    setStatus('connecting')
    setError(null)
    try {
      const token = await getToken()
      if (!token) {
        setStatus('signed-out')
        return
      }
      tokenRef.current = token
      let drive = driveRef.current ?? new DriveClient(token.value)
      drive.setToken(token.value)
      const me = await drive.getUser()
      const owner = readKey(OWNER_KEY)
      if (owner && owner !== me.email) {
        // A different coach is signing in on this device. Start them from a
        // clean slate so the last account's team never reaches their Drive.
        window.clearTimeout(saveTimer.current)
        drive = new DriveClient(token.value)
        writeKey(FOLDER_KEY, null)
        clearLocal()
        replaceData(emptyData())
      }
      driveRef.current = drive
      writeKey(OWNER_KEY, me.email)
      userRef.current = me
      setUser(me)
      writeKey(SIGNED_IN_KEY, '1')

      const folder = drive.folderId ?? (await drive.findTeamFolder(readKey(FOLDER_KEY)))
      if (!folder) {
        setStatus('choose-team')
        return
      }
      const missing = await drive.openTeamFolder(folder)
      if (missing.length > 0) {
        setStatus('choose-team')
        setError('FlipTurn can see the team folder but not all of its files. Tap "Join a team" and select every file in the folder.')
        return
      }
      await finishConnecting(folder, await drive.pull(), false)
    } catch (e) {
      setStatus('signed-out')
      setError((e as Error).message)
    }
  }, [finishConnecting, replaceData])

  const signIn = useCallback(() => connect(requestAccessToken), [connect])

  const startNewTeam = useCallback(async () => {
    const drive = driveRef.current
    if (!drive) return
    setStatus('connecting')
    setError(null)
    try {
      const withMe = userRef.current ? claimCoachProfile(userRef.current)(dataRef.current) : dataRef.current
      const folder = await drive.createTeamFolder(withMe)
      await finishConnecting(folder, {}, false)
    } catch (e) {
      setStatus('choose-team')
      setError((e as Error).message)
    }
  }, [finishConnecting])

  const joinTeam = useCallback(async () => {
    const drive = driveRef.current
    const token = tokenRef.current
    if (!drive || !token) return
    setError(null)
    try {
      const picked = await pickTeamFolder(token.value)
      if (!picked) return
      setStatus('connecting')
      let missing = await drive.openTeamFolder(picked.id)
      if (missing.length > 0) {
        await pickTeamFiles(token.value, picked.id)
        missing = await drive.openTeamFolder(picked.id)
      }
      if (missing.length > 0) {
        setStatus('choose-team')
        setError(`FlipTurn still can't open ${missing.join(', ')}. Try again and select every file in the folder.`)
        return
      }
      // Joining replaces whatever was on this device with the team's data.
      await finishConnecting(picked.id, await drive.pull(), true)
    } catch (e) {
      setStatus('choose-team')
      setError((e as Error).message)
    }
  }, [finishConnecting])

  // Signs out and removes the team's data from this device, so the next person
  // to use it can't see the roster.
  const forgetDevice = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    if (tokenRef.current) revokeToken(tokenRef.current.value)
    tokenRef.current = null
    driveRef.current = null
    userRef.current = null
    setUser(null)
    setFolderId(null)
    setError(null)
    for (const key of [SIGNED_IN_KEY, FOLDER_KEY, OWNER_KEY]) writeKey(key, null)
    clearLocal()
    dataRef.current = emptyData()
    setData(dataRef.current)
    setStatus('signed-out')
  }, [])

  // Saves any last changes to Drive first. If that fails, the coach stays signed
  // in so nothing is lost; forgetDevice skips the save.
  const signOut = useCallback(async () => {
    const drive = driveRef.current
    window.clearTimeout(saveTimer.current)
    if (drive?.folderId && !syncing.current && !(await ensureToken())) {
      setStatus('error')
      setError("Reconnect first so your latest changes are saved to Google Drive, then log out.")
      return
    }
    const token = tokenRef.current
    if (drive?.folderId && token && !syncing.current) {
      syncing.current = true
      setStatus('syncing')
      try {
        await drive.push(dataRef.current)
      } catch {
        setStatus('error')
        setError("Couldn't save your latest changes to Google Drive, so you're still signed in. Check your connection and try again.")
        return
      } finally {
        syncing.current = false
      }
    } else if (syncing.current) {
      setError('Still saving. Try signing out again in a moment.')
      return
    }
    forgetDevice()
  }, [ensureToken, forgetDevice])

  // A coach who signed in before is reconnected when the app opens, without a
  // tap when Google allows it (always in the iOS app; within the hour on the web).
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current || !googleClientId || !wasSignedIn()) return
    resumed.current = true
    preloadGoogle()
    void connect(silentToken)
  }, [connect])

  // On the website, once the hour is up, the coach's next tap renews the sign-in.
  // Google remembers the earlier consent, so its window closes by itself. Tried
  // once per expiry, so a cancelled window doesn't come back on every tap.
  const renewTried = useRef(false)
  useEffect(() => {
    if (status === 'synced') renewTried.current = false
    if (isNativeApp || status !== 'signed-out' || !wasSignedIn() || renewTried.current) return
    preloadGoogle()
    const onTap = (event: Event) => {
      const target = event.target as HTMLElement | null
      // Leave typing alone, and let sign-in buttons and the Google Drive card do their own thing.
      if (target?.closest('input, textarea, select, [contenteditable="true"], [data-no-renew]')) return
      renewTried.current = true
      document.removeEventListener('click', onTap, true)
      void signIn()
    }
    document.addEventListener('click', onTap, true)
    return () => document.removeEventListener('click', onTap, true)
  }, [status, signIn])

  // While the app is open and on screen, check for other coaches' changes every
  // 30 seconds. The check is one small request; files are read only when one changed.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const drive = driveRef.current
      if (document.visibilityState !== 'visible' || syncing.current || !drive?.folderId) return
      // A save that failed (say, a dropped connection) is retried here, so
      // the changes don't sit on this device until the next edit.
      if (statusRef.current === 'error') {
        void sync()
        return
      }
      if (statusRef.current !== 'synced') return
      void (async () => {
        if (!(await ensureToken())) {
          setStatus('signed-out')
          return
        }
        try {
          if (driveRef.current === drive && (await drive.hasRemoteChanges())) await sync()
        } catch {
          // A missed check is fine; the next one, or the next edit, catches up.
        }
      })()
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [ensureToken, sync])

  // Who can make backups, and the list, follow the open team folder.
  useEffect(() => {
    const drive = driveRef.current
    setCanManageBackups(Boolean(folderId && drive?.isOwner))
    setBackups(null)
    setBackupError(null)
  }, [folderId, user, setBackups])

  // Check for a finished day that needs its backup each time a save finishes,
  // and every 30 seconds so an app left open past midnight still makes one.
  useEffect(() => {
    if (status === 'synced') void autoBackup()
  }, [status, autoBackup])
  useEffect(() => {
    const timer = window.setInterval(() => void autoBackup(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [autoBackup])

  // Pick up other coaches' edits when the app comes back to the foreground.
  // When it goes to the background (switching apps, locking the phone, closing
  // the tab), save right away instead of waiting out the save delay, which the
  // phone may never let run.
  useEffect(() => {
    const flushSave = () => {
      if (saveTimer.current === undefined) return
      window.clearTimeout(saveTimer.current)
      saveTimer.current = undefined
      void sync()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void sync()
      else flushSave()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    window.addEventListener('pagehide', flushSave)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      window.removeEventListener('pagehide', flushSave)
    }
  }, [sync])

  return (
    <DataContext.Provider
      value={{
        data,
        update,
        status,
        error,
        folderId,
        user,
        signIn,
        signOut,
        forgetDevice,
        startNewTeam,
        joinTeam,
        backups: {
          list: backupList,
          canManage: canManageBackups,
          busy: backupBusy,
          error: backupError,
          refresh: refreshBackups,
          backUpNow,
          restore,
        },
      }}
    >
      {children}
    </DataContext.Provider>
  )
}

export function useData(): DataContextValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('useData must be used inside DataProvider')
  return value
}

export function wasSignedIn(): boolean {
  return readKey(SIGNED_IN_KEY) === '1'
}
