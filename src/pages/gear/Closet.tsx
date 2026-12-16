import { useEffect, useState, type ReactNode } from 'react'
import { Button, EmptyState, Field, Section, Sheet, inputClass } from '../../components/ui'
import { formatDate } from '../../lib/format'
import {
  bagContents,
  deleteClosetRecord,
  missingPieces,
  newBag,
  newShoppingItem,
  newSupply,
  overLimit,
  roomForBag,
  saveClosetRecord,
  sortBags,
  sortShopping,
  sortSupplies,
  swapBagPiece,
  swapCandidates,
  type BagPiece,
} from '../../data/closet'
import { assignToBag, exactBagsFor, isExact, isFreeBag, recommendSwimmers, swimmerNeeds, swimmersWithoutBags, type BagMatch } from '../../data/bagMatch'
import { setGearQuantity } from '../../data/actions'
import { useData } from '../../data/DataProvider'
import { gearItemId, orderLines, summarizeGear, teamFinSizes } from '../../data/gear'
import { PADDLE_SIZES, type AppData, type GearBag, type GearType, type ShoppingItem, type SupplyItem, type Swimmer } from '../../data/types'

type Draft<T> = Omit<T, 'updatedAt'>

const swimmerLabel = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`.trim()

function Row({ title, detail, notes, missing = [], onClick, right }: { title: string; detail?: string; notes?: string; missing?: string[]; onClick: () => void; right?: ReactNode }) {
  return (
    <li className="flex items-center gap-2 rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      {right}
      <button type="button" onClick={onClick} className="min-h-12 min-w-0 flex-1 px-3 py-2 text-left">
        <span className="block font-medium">{title}</span>
        {detail && <span className="block text-sm text-slate-500">{detail}</span>}
        {notes && <span className="block whitespace-pre-wrap text-xs text-amber-800">{notes}</span>}
        {missing.map((m) => (
          <span key={m} className="block text-xs font-medium text-red-700">
            {m}
          </span>
        ))}
      </button>
    </li>
  )
}

function SaveFooter({ onSave, onDelete, onClose, canSave = true }: { onSave: () => void; onDelete?: () => void; onClose: () => void; canSave?: boolean }) {
  return (
    <>
      {onDelete && (
        <Button
          variant="danger"
          onClick={() => {
            onDelete()
            onClose()
          }}
        >
          Delete
        </Button>
      )}
      <Button
        className="flex-1"
        disabled={!canSave}
        onClick={() => {
          onSave()
          onClose()
        }}
      >
        Save
      </Button>
    </>
  )
}

// The sheet for adding or editing one gear bag. Works the same for a bag
// that's free, assigned, or already with its swimmer.
export function BagEditor({ bag, onClose }: { bag: Draft<GearBag>; onClose: () => void }) {
  const { data, update } = useData()
  const [editing, setEditingRaw] = useState<Draft<GearBag>>(bag)
  // Other bags changed by "Switch with other bag", saved together with this one.
  const [pending, setPending] = useState<Map<string, GearBag>>(new Map())
  const all = sortBags(data.bags ?? [])
  const isNew = !all.some((b) => b.id === editing.id)
  // The data as it will be once the pending switches are saved.
  const working: AppData = pending.size ? { ...data, bags: (data.bags ?? []).map((b) => pending.get(b.id) ?? b) } : data
  const blocked = overLimit(working, editing)
  const swap = (piece: BagPiece, otherId: string) => {
    const other = working.bags.find((b) => b.id === otherId)
    if (!other) return
    const [mine, theirs] = swapBagPiece(editing, other, piece)
    setPending(new Map(pending).set(theirs.id, theirs))
    setEditingRaw(mine)
  }
  const swimmers = new Map(data.swimmers.filter((s) => !s.deleted).map((s) => [s.id, s]))
  const saved = all.find((b) => b.id === editing.id)
  const withSwimmer = Boolean(saved?.givenOn && saved.swimmerId && swimmers.has(saved.swimmerId))
  const changesHands = withSwimmer && editing.swimmerId !== saved?.swimmerId
  return (
    <Sheet
      title={isNew ? 'New gear bag' : `Bag ${editing.number}`}
      onClose={onClose}
      footer={
        <SaveFooter
          canSave={blocked.length === 0}
          onClose={onClose}
          onSave={() => update((d) => [...pending.values()].reduce((acc, b) => saveClosetRecord('bags', b)(acc), saveClosetRecord('bags', editing)(d)))}
          onDelete={isNew ? undefined : () => update(deleteClosetRecord('bags', editing.id))}
        />
      }
    >
      {withSwimmer && saved && !changesHands && (
        <p className="mb-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          With {swimmerLabel(swimmers.get(saved.swimmerId!)!)} since {formatDate(saved.givenOn!)}. Changes here keep it lent out.
        </p>
      )}
      {changesHands && (
        <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Saving moves this bag {editing.swimmerId ? 'to a new swimmer' : 'off its swimmer'}, so it comes off Lent out{editing.swimmerId ? ' and shows under Bags to hand out' : ''}.
        </p>
      )}
      <BagForm bag={editing} data={working} onChange={setEditingRaw} onSwap={swap} />
      {pending.size > 0 && (
        <p className="mt-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
          Save to also update {[...pending.values()].map((b) => `Bag ${b.number || '?'}`).join(' and ')}.
        </p>
      )}
      {isFreeBag(data, editing) && <Recommendations bag={editing} onPick={(m) => setEditingRaw(assignToBag(editing, m))} />}
      {blocked.length > 0 && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          Not enough {blocked.join(', ')} in Inventory. Pick something else, or raise the total in Inventory first.
        </p>
      )}
    </Sheet>
  )
}

export function GearBags() {
  const { data } = useData()
  const [editing, setEditing] = useState<Draft<GearBag> | null>(null)
  const [query, setQuery] = useState('')
  const [showOut, setShowOut] = useState(false)
  const swimmers = new Map(data.swimmers.filter((s) => !s.deleted).map((s) => [s.id, s]))
  const all = sortBags(data.bags ?? [])
  // Handed-over bags live under Lent out until they come back. "Show lent
  // out" or a search brings them back here so they can be edited.
  const isOut = (b: GearBag) => Boolean(b.givenOn && b.swimmerId && swimmers.has(b.swimmerId))
  const outCount = all.filter(isOut).length
  const bags = all.filter((b) => {
    const who = b.swimmerId && swimmers.get(b.swimmerId)
    if (!query && !showOut && isOut(b)) return false
    return `${b.number} ${who ? swimmerLabel(who) : ''} ${b.notes}`.toLowerCase().includes(query.toLowerCase())
  })
  const bagRoom = roomForBag(data, '').get('gearBag') ?? 0
  const bagTotal = data.gear.find((g) => g.id === 'gearBag' && !g.deleted)?.quantity ?? 0
  const missingCount = all.filter((b) => missingPieces(b).length > 0).length
  return (
    <Section
      title="Gear bags"
      subtitle={`${all.length} of ${bagTotal} bag${bagTotal === 1 ? '' : 's'} packed${outCount ? ` · ${outCount} lent out` : ''}${missingCount ? ` · ${missingCount} missing something` : ''}`}
      action={
        <Button variant="secondary" disabled={bagRoom < 1} onClick={() => setEditing(newBag())}>
          Add bag
        </Button>
      }
    >
      {bagRoom < 1 && (
        <p className="mb-3 text-sm text-slate-600">
          {all.length > bagTotal
            ? `${all.length} bags are listed but the Gear bags total is ${bagTotal}. Raise the total in Inventory above.`
            : `All ${bagTotal} gear bags are in use. To add another, raise the Gear bags total in Inventory above.`}
        </p>
      )}
      <SwimmersWithoutBags bags={all} onOpenBag={setEditing} />
      {all.length > 6 && <input className={`${inputClass} mb-3`} placeholder="Search bag number, swimmer or notes" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {outCount > 0 && !query && (
        <label className="mb-3 flex min-h-11 items-center gap-3 text-sm text-slate-700">
          <input type="checkbox" className="size-5 accent-brand-700" checked={showOut} onChange={(e) => setShowOut(e.target.checked)} />
          Show the {outCount} lent out bag{outCount === 1 ? '' : 's'} too
        </label>
      )}
      {all.length === 0 ? (
        <EmptyState>No gear bags yet. Add one, or import your gear spreadsheet.</EmptyState>
      ) : bags.length === 0 && !query ? (
        <EmptyState>Every bag is lent out. Tick the box above or tap a bag under Lent out to edit it.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {bags.map((b) => {
            const who = b.swimmerId ? swimmers.get(b.swimmerId) : null
            return (
              <Row
                key={b.id}
                title={`Bag ${b.number || '?'}${who ? ` · ${swimmerLabel(who)}` : ''}`}
                detail={[bagContents(b), who && (b.givenOn ? `Given ${formatDate(b.givenOn)}` : 'Not handed out yet')].filter(Boolean).join(' · ')}
                notes={b.notes}
                missing={missingPieces(b)}
                onClick={() => setEditing(b)}
              />
            )
          })}
        </ul>
      )}
      {editing && <BagEditor key={editing.id} bag={editing} onClose={() => setEditing(null)} />}
    </Section>
  )
}

const PIECE = { fins: 'fins', paddles: 'paddles' } as const

function needsText(s: Swimmer): string {
  const needs = swimmerNeeds(s)
  const part = (label: string, size: string | null) => (size === null ? `Own ${label.toLowerCase()}` : size ? `${label} ${size}` : `${label} size unknown`)
  return [part('Fins', needs.fins), part('Paddles', needs.paddles)].join(' · ')
}

// Active swimmers with no bag, what they need, and the free bags that already
// fit them. Tapping a bag opens it with its recommendations.
function SwimmersWithoutBags({ bags, onOpenBag }: { bags: GearBag[]; onOpenBag: (bag: GearBag) => void }) {
  const { data } = useData()
  const [open, setOpen] = useState(false)
  const waiting = swimmersWithoutBags(data)
  if (waiting.length === 0) return null
  const freeCount = bags.filter((b) => isFreeBag(data, b)).length
  return (
    <div className="mb-4 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
      <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>
          <span className="block font-semibold text-amber-900">
            {waiting.length} swimmer{waiting.length === 1 ? '' : 's'} without a bag
          </span>
          <span className="block text-sm text-amber-800">
            {freeCount} bag{freeCount === 1 ? '' : 's'} with nobody in {freeCount === 1 ? 'it' : 'them'}. Tap a bag to see who fits.
          </span>
        </span>
        <span aria-hidden className="text-amber-900">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <ul className="mt-2 grid gap-2 md:grid-cols-2">
          {waiting.map((s) => {
            const fits = exactBagsFor(data, s, bags)
            return (
              <li key={s.id} className="rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-200">
                <span className="block font-medium">{swimmerLabel(s)}</span>
                <span className="block text-sm text-slate-500">{needsText(s)}</span>
                {s.gearNotes && <span className="block whitespace-pre-wrap text-xs text-amber-800">{s.gearNotes}</span>}
                {fits.length > 0 && (
                  <span className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                    Fits:
                    {fits.map((b) => (
                      <button key={b.id} type="button" onClick={() => onOpenBag(b)} className="min-h-8 rounded-full bg-emerald-50 px-3 font-medium text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100">
                        Bag {b.number || '?'}
                      </button>
                    ))}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function swapText(m: BagMatch): string[] {
  return m.swaps.map((s) => {
    const what = s.from ? `Switch ${PIECE[s.piece]} ${s.from} → ${s.to}` : `Add ${PIECE[s.piece]} ${s.to}`
    return s.inCloset ? what : `${what} (none free in the closet)`
  })
}

// Swimmers without a bag who fit this one, best first. Picking one puts them
// in the bag and makes any switch the closet can cover; Save keeps it.
function Recommendations({ bag, onPick }: { bag: Draft<GearBag>; onPick: (match: BagMatch) => void }) {
  const { data } = useData()
  const [showAll, setShowAll] = useState(false)
  const matches = recommendSwimmers(data, bag)
  if (matches.length === 0) return <p className="mt-4 text-sm text-slate-500">Every active swimmer already has a bag.</p>
  const close = matches.filter((m) => m.swaps.length <= 1)
  const shown = showAll ? matches : close.slice(0, 8)
  const exact = matches.filter(isExact).length
  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <h3 className="font-semibold text-slate-900">Who fits this bag</h3>
      <p className="mb-2 text-sm text-slate-500">
        {exact ? `${exact} exact match${exact === 1 ? '' : 'es'}. ` : 'No exact matches. '}Tap a swimmer to put them in this bag, then Save.
      </p>
      {shown.length === 0 && <p className="text-sm text-slate-500">Nobody is within one switch of this bag.</p>}
      <ul className="space-y-2">
        {shown.map((m) => {
          const exact = isExact(m)
          const label = exact ? 'Exact' : m.swaps.length ? `${m.swaps.length} switch${m.swaps.length === 1 ? '' : 'es'}` : m.unknown.length ? 'Maybe' : 'Fits'
          return (
            <li key={m.swimmer.id}>
              <button type="button" onClick={() => onPick(m)} className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-white px-3 py-2 text-left ring-1 ring-slate-200 hover:ring-brand-500">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{swimmerLabel(m.swimmer)}</span>
                  <span className="block text-sm text-slate-500">{needsText(m.swimmer)}</span>
                  {swapText(m).map((t) => (
                    <span key={t} className="block text-xs font-medium text-amber-800">
                      {t}
                    </span>
                  ))}
                  {m.spare.length > 0 && (
                    <span className="block text-xs text-slate-500">Has own {m.spare.join(' and ')}, so the bag's can go back to the closet</span>
                  )}
                  {m.unknown.length > 0 && <span className="block text-xs text-slate-500">No {m.unknown.map((p) => (p === 'fins' ? 'fin' : 'paddle')).join(' or ')} size on file</span>}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${exact ? 'bg-emerald-50 text-emerald-800' : m.swaps.length ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}
                >
                  {label}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {matches.length > shown.length && (
        <Button variant="ghost" className="mt-2" onClick={() => setShowAll(true)}>
          Show all {matches.length} swimmers without a bag
        </Button>
      )}
    </div>
  )
}

function BagForm({
  bag,
  data,
  onChange,
  onSwap,
}: {
  bag: Draft<GearBag>
  data: AppData
  onChange: (bag: Draft<GearBag>) => void
  onSwap: (piece: BagPiece, otherBagId: string) => void
}) {
  const [switching, setSwitching] = useState<BagPiece | null>(null)
  const set = (change: Partial<GearBag>) => onChange({ ...bag, ...change })
  const swimmers = data.swimmers.filter((s) => !s.deleted).sort((a, b) => swimmerLabel(a).localeCompare(swimmerLabel(b)))
  const finSizes = teamFinSizes(data)
  const room = roomForBag(data, bag.id)
  const left = (itemId: string) => Math.max(0, room.get(itemId) ?? 0)
  const sizeOption = (type: 'fins' | 'paddles', size: string, current: string) => {
    const n = left(gearItemId(type, size)) - (size === current ? 1 : 0)
    return (
      <option key={size} value={size} disabled={n < 1 && size !== current}>
        {size} {n < 1 ? '(none left)' : `(${n} more left)`}
      </option>
    )
  }
  const check = (key: 'kickboard' | 'pullBuoy', label: string) => {
    const on = Boolean(bag[key])
    const n = left(key) - (on ? 1 : 0)
    return (
      <label className={`flex min-h-11 items-center gap-3 rounded-xl bg-slate-50 px-3 ${!on && n < 1 ? 'text-slate-400' : ''}`}>
        <input type="checkbox" className="size-5 accent-brand-700" checked={on} disabled={!on && n < 1} onChange={(e) => set({ [key]: e.target.checked })} />
        <span className="flex-1 font-medium">{label}</span>
        <span className="text-xs">{n < 1 ? 'None left' : `${n} more left`}</span>
      </label>
    )
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Bag number">
          <input className={inputClass} inputMode="numeric" value={bag.number} onChange={(e) => set({ number: e.target.value })} />
        </Field>
        <Field label="Swimmer">
          <select className={inputClass} value={bag.swimmerId ?? ''} onChange={(e) => set({ swimmerId: e.target.value || null })}>
            <option value="">Nobody</option>
            {swimmers.map((s) => (
              <option key={s.id} value={s.id}>
                {swimmerLabel(s)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fin number">
          <input className={inputClass} value={bag.finNumber} onChange={(e) => set({ finNumber: e.target.value })} />
        </Field>
        <Field label="Paddle number">
          <input className={inputClass} value={bag.paddleNumber} onChange={(e) => set({ paddleNumber: e.target.value })} />
        </Field>
        <div>
          <Field label="Fin size">
            <select className={inputClass} value={bag.finSize} onChange={(e) => set({ finSize: e.target.value })}>
              <option value="">None</option>
              {[...new Set([...finSizes, bag.finSize].filter(Boolean))].map((s) => sizeOption('fins', s, bag.finSize))}
            </select>
          </Field>
          <SwitchButton open={switching === 'fins'} onClick={() => setSwitching(switching === 'fins' ? null : 'fins')} />
        </div>
        <div>
          <Field label="Paddle size">
            <select className={inputClass} value={bag.paddleSize} onChange={(e) => set({ paddleSize: e.target.value })}>
              <option value="">None</option>
              {[...new Set([...PADDLE_SIZES, bag.paddleSize].filter(Boolean))].map((s) => sizeOption('paddles', s, bag.paddleSize))}
            </select>
          </Field>
          <SwitchButton open={switching === 'paddles'} onClick={() => setSwitching(switching === 'paddles' ? null : 'paddles')} />
        </div>
      </div>
      {switching && (
        <SwitchPicker
          bag={bag}
          bags={data.bags ?? []}
          piece={switching}
          swimmers={data.swimmers}
          onPick={(id) => {
            onSwap(switching, id)
            setSwitching(null)
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        {check('kickboard', 'Kickboard')}
        {check('pullBuoy', 'Pull buoy')}
      </div>
      {missingPieces(bag).length > 0 && (
        <div className="text-sm font-medium text-red-700">
          {missingPieces(bag).map((m) => (
            <div key={m}>{m}</div>
          ))}
        </div>
      )}
      <Field label="Notes">
        <textarea className={`${inputClass} h-20 py-2`} value={bag.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </div>
  )
}

function SwitchButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={`mt-1.5 min-h-8 w-full rounded-lg px-2 text-xs font-medium ring-1 ${open ? 'bg-brand-50 text-brand-900 ring-brand-500' : 'bg-white text-brand-700 ring-slate-300 hover:bg-brand-50'}`}
    >
      Switch w/ other bag
    </button>
  )
}

const pieceText = (b: Pick<GearBag, 'finSize' | 'finNumber' | 'paddleSize' | 'paddleNumber'>, piece: BagPiece) => {
  const [size, number] = piece === 'fins' ? [b.finSize, b.finNumber] : [b.paddleSize, b.paddleNumber]
  return size ? `${piece === 'fins' ? 'Fins' : 'Paddles'} ${size}${number ? ` #${number}` : ''}` : `No ${piece}`
}

// Pick the bag to trade fins or paddles with. Nothing is saved until Save.
function SwitchPicker({
  bag,
  bags,
  piece,
  swimmers,
  onPick,
}: {
  bag: Draft<GearBag>
  bags: GearBag[]
  piece: BagPiece
  swimmers: Swimmer[]
  onPick: (bagId: string) => void
}) {
  const names = new Map(swimmers.filter((s) => !s.deleted).map((s) => [s.id, swimmerLabel(s)]))
  const options = swapCandidates(bags, bag, piece)
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <p className="mb-2 text-sm text-slate-600">
        Switch {piece} with which bag? This bag has {pieceText(bag, piece).toLowerCase()}.
      </p>
      {options.length === 0 ? (
        <p className="text-sm text-slate-500">No other bag has {piece} to switch with.</p>
      ) : (
        <ul className="max-h-64 space-y-1.5 overflow-y-auto">
          {options.map((b) => {
            const who = b.swimmerId && names.get(b.swimmerId)
            return (
              <li key={b.id}>
                <button type="button" onClick={() => onPick(b.id)} className="flex min-h-11 w-full items-center gap-3 rounded-lg bg-white px-3 py-1.5 text-left ring-1 ring-slate-200 hover:ring-brand-500">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      Bag {b.number || '?'}
                      {who ? ` · ${who}` : ''}
                    </span>
                    {b.givenOn && who && <span className="block text-xs text-slate-500">With the swimmer now</span>}
                  </span>
                  <span className="shrink-0 text-sm text-slate-600">{pieceText(b, piece)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function Supplies() {
  const { data, update } = useData()
  const [editing, setEditing] = useState<Draft<SupplyItem> | null>(null)
  const all = sortSupplies(data.supplies ?? [])
  const isNew = editing && !all.some((i) => i.id === editing.id)
  return (
    <Section title="Other supplies" subtitle="Caps, suits, towels, cords, spare fins and anything else in the closet." action={<Button variant="secondary" onClick={() => setEditing(newSupply())}>Add item</Button>}>
      {all.length === 0 ? (
        <EmptyState>Nothing listed yet.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {all.map((i) => (
            <Row
              key={i.id}
              title={`${i.quantity ?? '?'} × ${i.name}`}
              detail={[i.size && `Size ${i.size}`, i.number && `#${i.number}`].filter(Boolean).join(' · ')}
              notes={i.notes}
              onClick={() => setEditing(i)}
            />
          ))}
        </ul>
      )}
      {editing && (
        <Sheet
          title={isNew ? 'New item' : editing.name}
          onClose={() => setEditing(null)}
          footer={
            <SaveFooter
              canSave={Boolean(editing.name.trim())}
              onClose={() => setEditing(null)}
              onSave={() => update(saveClosetRecord('supplies', { ...editing, name: editing.name.trim() }))}
              onDelete={isNew ? undefined : () => update(deleteClosetRecord('supplies', editing.id))}
            />
          }
        >
          <ItemFields
            name={editing.name}
            quantity={editing.quantity}
            size={editing.size}
            notes={editing.notes}
            number={editing.number}
            onChange={(change) => setEditing({ ...editing, ...change })}
          />
        </Sheet>
      )}
    </Section>
  )
}

// What the gear counts say to order comes first, worked out live from
// inventory and active swimmers, then anything a coach added by hand.
// Ticking one adds it to inventory, so it drops off the list; Undo puts the
// inventory back for 15 seconds.
export function ShoppingList({ onOpenGear }: { onOpenGear?: (type: GearType) => void }) {
  const { data, update } = useData()
  const [editing, setEditing] = useState<Draft<ShoppingItem> | null>(null)
  const [lastAdded, setLastAdded] = useState<{ itemId: string; before: number; label: string } | null>(null)
  const all = sortShopping(data.shopping ?? [])
  const summaries = summarizeGear(data.gear, data.swimmers, data.loans, teamFinSizes(data), data.bags ?? [])
  const toOrder = orderLines(summaries)
  const inventoryOf = (itemId: string) => summaries.flatMap((s) => s.lines).find((l) => l.itemId === itemId)?.inventory ?? 0

  useEffect(() => {
    if (!lastAdded) return
    const timer = window.setTimeout(() => setLastAdded(null), 15000)
    return () => window.clearTimeout(timer)
  }, [lastAdded])

  const receive = (l: (typeof toOrder)[number]) => {
    const before = inventoryOf(l.itemId)
    update(setGearQuantity(l.itemId, before + l.quantity))
    setLastAdded({ itemId: l.itemId, before, label: `${l.quantity} ${l.label}${l.size ? ` (size ${l.size})` : ''}` })
  }
  const isNew = editing && !all.some((i) => i.id === editing.id)
  const left = toOrder.length + all.filter((i) => !i.done).length
  return (
    <Section title="Shopping list" subtitle={`${left} to buy`} action={<Button variant="secondary" onClick={() => setEditing(newShoppingItem())}>Add item</Button>}>
      {toOrder.length === 0 && all.length === 0 ? (
        <EmptyState>Nothing to buy.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {toOrder.map((l) => (
            <Row
              key={l.itemId}
              title={`${l.quantity} × ${l.label}`}
              detail={l.size ? `Size ${l.size}` : undefined}
              notes="From To order. Tick it when it arrives to add it to inventory."
              onClick={() => onOpenGear?.(l.type)}
              right={
                <label className="flex size-12 shrink-0 items-center justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Add ${l.quantity} ${l.label}${l.size ? ` size ${l.size}` : ''} to inventory`}
                    className="size-6 accent-brand-700"
                    checked={false}
                    onChange={() => receive(l)}
                  />
                </label>
              }
            />
          ))}
          {all.map((i) => (
            <Row
              key={i.id}
              title={`${i.quantity ?? ''}${i.quantity !== null ? ' × ' : ''}${i.item}`}
              detail={i.size}
              notes={i.notes}
              onClick={() => setEditing(i)}
              right={
                <label className="flex size-12 shrink-0 items-center justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Bought ${i.item}`}
                    className="size-6 accent-brand-700"
                    checked={i.done}
                    onChange={(e) => update(saveClosetRecord('shopping', { ...i, done: e.target.checked }))}
                  />
                </label>
              }
            />
          ))}
        </ul>
      )}
      {editing && (
        <Sheet
          title={isNew ? 'New item' : editing.item}
          onClose={() => setEditing(null)}
          footer={
            <SaveFooter
              canSave={Boolean(editing.item.trim())}
              onClose={() => setEditing(null)}
              onSave={() => update(saveClosetRecord('shopping', { ...editing, item: editing.item.trim() }))}
              onDelete={isNew ? undefined : () => update(deleteClosetRecord('shopping', editing.id))}
            />
          }
        >
          <ItemFields
            name={editing.item}
            quantity={editing.quantity}
            size={editing.size}
            notes={editing.notes}
            onChange={({ name, ...rest }) => setEditing({ ...editing, ...rest, ...(name !== undefined ? { item: name } : {}) })}
          />
        </Sheet>
      )}
      {lastAdded && (
        <div
          role="status"
          className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl bg-slate-900 py-2 pr-2 pl-4 text-sm text-white shadow-lg wide:bottom-6"
        >
          <span className="min-w-0">Added {lastAdded.label} to inventory</span>
          <button
            type="button"
            className="min-h-10 shrink-0 rounded-lg px-3 font-semibold text-amber-300 hover:bg-white/10"
            onClick={() => {
              update(setGearQuantity(lastAdded.itemId, lastAdded.before))
              setLastAdded(null)
            }}
          >
            Undo
          </button>
        </div>
      )}
    </Section>
  )
}

function ItemFields({
  name,
  quantity,
  size,
  number,
  notes,
  onChange,
}: {
  name: string
  quantity: number | null
  size: string
  number?: string
  notes: string
  onChange: (change: { name?: string; quantity?: number | null; size?: string; number?: string; notes?: string }) => void
}) {
  return (
    <div className="space-y-3">
      <Field label="Item">
        <input className={inputClass} value={name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity">
          <input
            className={inputClass}
            inputMode="numeric"
            value={quantity ?? ''}
            placeholder="?"
            onChange={(e) => {
              const n = parseFloat(e.target.value)
              onChange({ quantity: Number.isFinite(n) ? n : null })
            }}
          />
        </Field>
        <Field label="Size or type">
          <input className={inputClass} value={size} onChange={(e) => onChange({ size: e.target.value })} />
        </Field>
        {number !== undefined && (
          <Field label="Number">
            <input className={inputClass} value={number} onChange={(e) => onChange({ number: e.target.value })} />
          </Field>
        )}
      </div>
      <Field label="Notes">
        <textarea className={`${inputClass} h-20 py-2`} value={notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </Field>
    </div>
  )
}
