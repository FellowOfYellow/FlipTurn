import { useEffect, useState } from 'react'
import { Avatar, Button, EmptyState, Field, PageHeader, PhotoField, Section, Sheet, inputClass } from '../components/ui'
import {
  LOCAL_COACH_ID,
  coachIdFor,
  deleteCoach,
  findMyCoach,
  newId,
  photoFor,
  saveCoach,
  setPhoto,
  setSchoolName,
  updateTeam,
  yearsCoaching,
} from '../data/actions'
import { BACKUP_LABELS, type BackupInfo } from '../data/backups'
import { useData, wasSignedIn } from '../data/DataProvider'
import { FOLDER_NAME } from '../data/drive'
import { sortSizes, teamFinSizes } from '../data/gear'
import { pickerAvailable } from '../data/picker'
import type { Coach } from '../data/types'

type Draft = Omit<Coach, 'updatedAt'>

export default function ProfilePage() {
  const { data, update, user } = useData()
  const [editing, setEditing] = useState<Draft | null>(null)
  const [inviting, setInviting] = useState(false)
  const team = data.team.find((t) => t.id === 'team')
  const saved = team?.schoolName ?? ''
  const me = findMyCoach(data, user?.email ?? null)
  const myDraft: Draft = me ?? {
    id: user ? coachIdFor(user.email) : LOCAL_COACH_ID,
    name: user?.name ?? '',
    title: 'Head Coach',
    startYear: null,
    email: user?.email ?? '',
  }
  const staff = data.coaches.filter((c) => !c.deleted).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <>
      <PageHeader title="Profile" action={<LogOutButton />} />

      <Section title="My profile">
        <div className="flex max-w-xl items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <Avatar id={myDraft.id} name={myDraft.name || '?'} size="md" />
          <div className="min-w-0 flex-1">
            {me ? (
              <>
                <div className="truncate text-lg font-semibold">{me.name}</div>
                <div className="text-sm text-slate-600">{me.title}</div>
                <div className="text-sm text-slate-500">{coachingLine(me.startYear)}</div>
              </>
            ) : (
              <div className="text-sm text-slate-600">Add your name, title and photo so the team knows who's coaching.</div>
            )}
          </div>
          <Button variant="secondary" onClick={() => setEditing(myDraft)}>
            {me ? 'Edit' : 'Set up'}
          </Button>
        </div>
      </Section>

      <Section
        title="Coaching staff"
        action={
          <Button variant="secondary" onClick={() => setInviting(true)}>
            Add coach
          </Button>
        }
      >
        {staff.length === 0 ? (
          <EmptyState>No coaches yet. Set up your profile above, then add the rest of your staff.</EmptyState>
        ) : (
          <ul className="max-w-xl space-y-2">
            {staff.map((coach) => (
              <li key={coach.id}>
                <button
                  type="button"
                  onClick={() => setEditing(coach)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-white px-3 py-2 text-left shadow-sm ring-1 ring-slate-200 hover:ring-brand-500"
                >
                  <Avatar id={coach.id} name={coach.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {coach.name}
                      {coach.id === me?.id && <span className="ml-2 text-xs font-medium text-slate-500">You</span>}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {[coach.title, coachingLine(coach.startYear, true)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Team">
        <div className="max-w-xl rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          {/* Keyed on the saved name so a change synced from another coach resets the field. */}
          <SchoolField key={saved} saved={saved} onSave={(name) => update(setSchoolName(name))} />
          <p className="mt-2 text-xs text-slate-500">Shared by every coach on the team.</p>
          <TeamExtras key={`${team?.updatedAt ?? 0}`} />
        </div>
      </Section>

      <DriveSection />

      <BackupsSection />

      <p className="px-4 py-6 text-center text-xs text-slate-500">
        <a className="underline" href="https://fellowofyellow.github.io/FlipTurn/privacy.html" target="_blank" rel="noreferrer">
          Privacy policy
        </a>
        {' · '}
        <a className="underline" href="https://fellowofyellow.github.io/FlipTurn/terms.html" target="_blank" rel="noreferrer">
          Terms of use
        </a>
        {' · '}
        <a className="underline" href="https://github.com/FellowOfYellow/FlipTurn/issues" target="_blank" rel="noreferrer">
          Support
        </a>
      </p>

      {editing && (
        <CoachForm
          coach={editing}
          isMe={editing.id === myDraft.id}
          isNew={!data.coaches.some((c) => c.id === editing.id && !c.deleted)}
          photo={photoFor(data, editing.id)}
          onSave={(coach, photo) => {
            update((d) => setPhoto(coach.id, photo)(saveCoach(coach)(d)))
            setEditing(null)
          }}
          onDelete={() => {
            update(deleteCoach(editing.id))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {inviting && (
        <InviteSheet
          onAddProfile={() => {
            setInviting(false)
            setEditing({ id: newId(), name: '', title: 'Assistant Coach', startYear: null, email: '' })
          }}
          onClose={() => setInviting(false)}
        />
      )}
    </>
  )
}

function coachingLine(startYear: number | null, short = false): string {
  const years = yearsCoaching(startYear)
  if (years === null) return short ? '' : 'Years coaching not set'
  const label = `${years} year${years === 1 ? '' : 's'}`
  return short ? label : `${label} coaching the team (since ${startYear})`
}

function SchoolField({ saved, onSave }: { saved: string; onSave: (name: string) => void }) {
  const [school, setSchool] = useState(saved)
  return (
    <Field label="School name">
      <input
        id="school-name"
        className={inputClass}
        value={school}
        placeholder="e.g. Lincoln High School"
        onChange={(e) => setSchool(e.target.value)}
        onBlur={() => school.trim() !== saved && onSave(school.trim())}
      />
    </Field>
  )
}

function CoachForm({
  coach,
  isMe,
  isNew,
  photo: initialPhoto,
  onSave,
  onDelete,
  onClose,
}: {
  coach: Draft
  isMe: boolean
  isNew: boolean
  photo: string | null
  onSave: (coach: Draft, photo: string | null) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [form, setForm] = useState(coach)
  const [photo, setPhotoValue] = useState(initialPhoto)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [thisYear] = useState(() => new Date().getFullYear())
  const years = Array.from({ length: 41 }, (_, i) => thisYear - i)
  const valid = form.name.trim() !== ''
  const submit = () => valid && onSave({ ...form, name: form.name.trim(), title: form.title.trim() }, photo)

  return (
    <Sheet
      title={isMe ? 'My profile' : isNew ? 'Add coach' : `Edit ${coach.name}`}
      onClose={onClose}
      footer={
        confirmingRemove ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmingRemove(false)}>
              Cancel
            </Button>
            <Button variant="danger" className="flex-1" onClick={onDelete}>
              Yes, remove {coach.name}
            </Button>
          </>
        ) : (
          <>
            {!isNew && !isMe && (
              <Button variant="danger" onClick={() => setConfirmingRemove(true)}>
                Remove
              </Button>
            )}
            <Button className="flex-1" disabled={!valid} onClick={submit}>
              Save
            </Button>
          </>
        )
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <PhotoField name={form.name} value={photo} onChange={setPhotoValue} />
        <Field label="Name">
          <input
            id="coach-name"
            className={inputClass}
            value={form.name}
            autoComplete="off"
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </Field>
        <Field label="Title">
          <input
            id="coach-title"
            className={inputClass}
            value={form.title}
            placeholder="e.g. Head Coach, Assistant Coach, Diving Coach"
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
        </Field>
        <Field label="First season coaching this team">
          <select
            id="coach-startYear"
            className={inputClass}
            value={form.startYear ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, startYear: e.target.value ? Number(e.target.value) : null }))}
          >
            <option value="">Not set</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}–{String(y + 1).slice(2)}
              </option>
            ))}
          </select>
        </Field>
        {form.startYear && <p className="text-sm text-slate-500">{coachingLine(form.startYear)}</p>}
        {form.email && <p className="text-xs text-slate-500">Linked to the Google account {form.email}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}

function InviteSheet({ onAddProfile, onClose }: { onAddProfile: () => void; onClose: () => void }) {
  const { folderId } = useData()
  return (
    <Sheet
      title="Add a coach"
      onClose={onClose}
      footer={
        <Button className="flex-1" variant="secondary" onClick={onAddProfile}>
          Add a profile without sharing
        </Button>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        To let another coach see and edit the team's data, share the {FOLDER_NAME} folder with them:
      </p>
      <ol className="list-inside list-decimal space-y-2 text-sm text-slate-800">
        <li>
          {folderId ? (
            <a className="font-semibold text-brand-700 underline" href={`https://drive.google.com/drive/folders/${folderId}`} target="_blank" rel="noreferrer">
              Open the {FOLDER_NAME} folder in Google Drive
            </a>
          ) : (
            <>Open the {FOLDER_NAME} folder in Google Drive</>
          )}
          .
        </li>
        <li>
          Tap <strong>Share</strong>, add the coach's Gmail address, and make them an <strong>Editor</strong>.
        </li>
        <li>
          They open FlipTurn, tap <strong>Sign in with Google</strong>, then <strong>Join a team</strong> and choose the folder.
        </li>
      </ol>
      <p className="mt-4 text-sm text-slate-500">Their profile appears in Coaching staff the first time they sign in.</p>
    </Sheet>
  )
}

function DriveSection() {
  const { status, error, folderId, user, signIn, signOut, forgetDevice, startNewTeam, joinTeam } = useData()
  const [confirmingNew, setConfirmingNew] = useState(false)
  const [confirmingForget, setConfirmingForget] = useState(false)
  const forget = confirmingForget ? (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <p className="text-sm">
        This removes the team's data from this device. Anything that hasn't been saved to Google Drive yet will be lost. The
        team's data in Drive isn't touched.
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setConfirmingForget(false)}>
          Back
        </Button>
        <Button
          className="flex-1"
          onClick={() => {
            setConfirmingForget(false)
            forgetDevice()
          }}
        >
          Remove data from this device
        </Button>
      </div>
    </div>
  ) : (
    <button type="button" className="min-h-11 text-sm font-semibold text-slate-600 underline" onClick={() => setConfirmingForget(true)}>
      Remove team data from this device
    </button>
  )
  const connected = status === 'synced' || status === 'syncing' || status === 'error'

  return (
    <Section title="Google Drive">
      {/* Taps in this card never start the automatic sign-in renewal; its buttons do their own thing. */}
      <div data-no-renew className="max-w-xl space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        {status === 'local-only' ? (
          <p className="text-sm text-slate-600">
            Google sign-in isn't set up for this copy of FlipTurn yet, so data is saved on this device only.
          </p>
        ) : status === 'choose-team' ? (
          <>
            <p className="text-sm text-slate-600">
              Signed in as <strong>{user?.email}</strong>. Is this a new team, or are you joining a team another coach already set up?
            </p>
            {error && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{error}</p>}
            {confirmingNew ? (
              <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                <p className="text-sm">
                  This creates a {FOLDER_NAME} folder in your Google Drive with everything on this device. If another coach already
                  shared a team with you, join it instead.
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setConfirmingNew(false)}>
                    Back
                  </Button>
                  <Button className="flex-1" onClick={() => void startNewTeam()}>
                    Create the team folder
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button className="flex-1" onClick={() => setConfirmingNew(true)}>
                  Start a new team
                </Button>
                <Button className="flex-1" variant="secondary" onClick={() => void joinTeam()} disabled={!pickerAvailable}>
                  Join a team
                </Button>
              </div>
            )}
            {!pickerAvailable && <p className="text-xs text-slate-500">Joining a shared team needs the Google API key, which isn't set up yet.</p>}
            <p className="text-xs text-slate-500">Joining replaces what's on this device with the team's data.</p>
          </>
        ) : connected ? (
          <>
            <p className="text-sm text-slate-600">
              Signed in as <strong>{user?.email}</strong>. Team data is saved in the <strong>{FOLDER_NAME}</strong> folder in Google Drive.
            </p>
            <p className="text-sm text-slate-500">{status === 'syncing' ? 'Saving…' : status === 'error' ? error : 'All changes saved.'}</p>
            {folderId && (
              <a
                className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline"
                href={`https://drive.google.com/drive/folders/${folderId}`}
                target="_blank"
                rel="noreferrer"
              >
                Open the {FOLDER_NAME} folder
              </a>
            )}
            <Button variant="secondary" onClick={() => void signOut()} disabled={status === 'syncing'}>
              Sign out
            </Button>
            <p className="text-xs text-slate-500">Signing out removes the team's data from this device. It stays in Google Drive.</p>
            {status === 'error' && forget}
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">Sign in to save team data to Google Drive and share it with other coaches.</p>
            {error && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{error}</p>}
            <Button onClick={() => void signIn()} disabled={status === 'connecting'}>
              {status === 'connecting' ? 'Connecting…' : 'Sign in with Google'}
            </Button>
            {wasSignedIn() && status !== 'connecting' && forget}
          </>
        )}
      </div>
    </Section>
  )
}

function backupTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

const SHOWN_BACKUPS = 10

// Back up now, the list of backups, and restoring one.
function BackupsSection() {
  const { status, folderId, backups } = useData()
  const [showAll, setShowAll] = useState(false)
  const [restoring, setRestoring] = useState<BackupInfo | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { list, canManage, busy, error, refresh } = backups
  const connected = Boolean(folderId) && (status === 'synced' || status === 'syncing' || status === 'error')
  useEffect(() => {
    if (connected && canManage && list === null) void refresh()
  }, [connected, canManage, list, refresh])
  if (!connected) return null

  const shown = showAll ? (list ?? []) : (list ?? []).slice(0, SHOWN_BACKUPS)
  return (
    <Section title="Backups">
      <div data-no-renew className="max-w-xl space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        {!canManage ? (
          <p className="text-sm text-slate-600">
            Backups are made and restored by the coach who owns the {FOLDER_NAME} folder in Google Drive.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              At the end of any day with changes, FlipTurn saves a copy of the team's data to the <strong>Backups</strong> folder in
              Google Drive. It saves it the next time the app is open, since nothing runs while FlipTurn is closed. End-of-day
              backups are kept for 90 days.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={async () => {
                  setNotice(null)
                  if (await backups.backUpNow()) setNotice('Backup saved.')
                }}
                disabled={busy !== null}
              >
                {busy === 'backing-up' ? 'Backing up…' : 'Back up now'}
              </Button>
              <span className="text-sm text-slate-500">
                {list === null ? 'Loading backups…' : list[0] ? `Last backup: ${backupTime(list[0].createdAt)}` : 'No backups yet.'}
              </span>
            </div>
            {notice && <p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">{notice}</p>}
            {error && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{error}</p>}
            {shown.length > 0 && (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {shown.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{backupTime(b.createdAt)}</span>
                      <span className="block truncate text-xs text-slate-500">{[BACKUP_LABELS[b.kind], b.by].filter(Boolean).join(' · ')}</span>
                    </span>
                    <Button variant="secondary" onClick={() => setRestoring(b)} disabled={busy !== null}>
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {(list?.length ?? 0) > SHOWN_BACKUPS && (
              <button type="button" className="min-h-11 text-sm font-semibold text-brand-700 underline" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${list!.length} backups`}
              </button>
            )}
          </>
        )}
      </div>
      {restoring && (
        <RestoreSheet
          backup={restoring}
          busy={busy === 'restoring'}
          onRestore={async (backUpFirst) => {
            setNotice(null)
            if (await backups.restore(restoring.id, backUpFirst)) {
              setNotice(`Restored the backup from ${backupTime(restoring.createdAt)}.`)
              setRestoring(null)
            }
          }}
          onClose={() => !busy && setRestoring(null)}
        />
      )}
    </Section>
  )
}

function RestoreSheet({
  backup,
  busy,
  onRestore,
  onClose,
}: {
  backup: BackupInfo
  busy: boolean
  onRestore: (backUpFirst: boolean) => void
  onClose: () => void
}) {
  const { backups } = useData()
  return (
    <Sheet title="Restore this backup?" onClose={onClose}>
      <div data-no-renew className="space-y-3">
        <p className="text-sm text-slate-700">
          This puts the team's data back to how it was on <strong>{backupTime(backup.createdAt)}</strong>, for every coach.
        </p>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Anything added or changed since then will be lost. Do you want to back up the team's current data first, so you can come
          back to it?
        </p>
        {backups.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-900">{backups.error}</p>}
        <div className="flex flex-col gap-2">
          <Button onClick={() => onRestore(true)} disabled={busy}>
            {busy ? 'Restoring…' : 'Back up current data, then restore'}
          </Button>
          <Button variant="danger" onClick={() => onRestore(false)} disabled={busy}>
            Restore without a backup
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

// Fin sizes and team notes. Keyed on the team record so a synced change from
// another coach refreshes the fields.
function TeamExtras() {
  const { data, update } = useData()
  const team = data.team.find((t) => t.id === 'team')
  const sizes = teamFinSizes(data)
  const [sizeText, setSizeText] = useState(sizes.join(', '))
  const [notes, setNotes] = useState(team?.notes ?? '')
  const saveSizes = () => {
    const list = sortSizes(sizeText.split(',').map((s) => s.trim()).filter(Boolean))
    if (list.join() !== sizes.join()) update(updateTeam({ finSizes: list }))
    setSizeText(list.join(', '))
  }
  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      <Field label="Fin sizes (separate with commas)">
        <input id="team-finSizes" className={inputClass} value={sizeText} onChange={(e) => setSizeText(e.target.value)} onBlur={saveSizes} />
      </Field>
      <p className="text-xs text-slate-500">Used for swimmer fin sizes and gear counts, e.g. 4.5-5, 6-7, 7.5-9.</p>
      <Field label="Team notes">
        <textarea
          id="team-notes"
          className={`${inputClass} h-32 py-2 font-mono text-sm`}
          value={notes}
          placeholder="Anything the whole staff should know"
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== (team?.notes ?? '') && update(updateTeam({ notes }))}
        />
      </Field>
    </div>
  )
}

// Logs out of Google on this device: saves any last changes to Drive, signs out
// of Google (so the iOS app and the website stop reconnecting on their own) and
// removes the team's data from this device. The data stays in Google Drive.
function LogOutButton() {
  const { status, error, user, signOut } = useData()
  const [confirming, setConfirming] = useState(false)
  if (!user && !wasSignedIn()) return null
  return (
    <div data-no-renew className="relative">
      <Button variant="secondary" onClick={() => setConfirming(true)} disabled={status === 'syncing'}>
        Log out
      </Button>
      {confirming && (
        <div className="absolute right-0 z-20 mt-2 w-72 space-y-3 rounded-2xl bg-white p-4 text-sm shadow-lg ring-1 ring-slate-200">
          <p>
            Log out{user ? <> of <strong>{user.email}</strong></> : ''}? Your team stays in Google Drive. It's removed from this
            device until you sign in again.
          </p>
          {status === 'error' && error && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">{error}</p>}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={() => void signOut()} disabled={status === 'syncing'}>
              {status === 'syncing' ? 'Saving…' : 'Log out'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
