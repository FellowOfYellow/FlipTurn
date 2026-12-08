import { today } from './actions'
import { bagUsage, summarizeGear, teamFinSizes } from './gear'
import type { AppData, GearBag, ShoppingItem, SupplyItem } from './types'

// Gear bags, other supplies and the shopping list: simple saves and deletes
// passed to update().

type Draft<T> = Omit<T, 'updatedAt'>
type ClosetKey = 'bags' | 'supplies' | 'shopping'
type ClosetRecord = { bags: GearBag; supplies: SupplyItem; shopping: ShoppingItem }

export const saveClosetRecord =
  <K extends ClosetKey>(key: K, record: Draft<ClosetRecord[K]>) =>
  (data: AppData): AppData => {
    const list = (data[key] ?? []) as ClosetRecord[K][]
    let stamped = { ...record, updatedAt: Date.now() } as ClosetRecord[K]
    // A bag that changes hands hasn't been given to the new swimmer yet.
    if (key === 'bags') {
      const bag = stamped as GearBag
      const before = list.find((r) => r.id === record.id) as GearBag | undefined
      if (!bag.swimmerId || (before && before.swimmerId !== bag.swimmerId)) stamped = { ...bag, givenOn: null } as ClosetRecord[K]
    }
    const next = list.some((r) => r.id === record.id) ? list.map((r) => (r.id === record.id ? stamped : r)) : [...list, stamped]
    return { ...data, [key]: next }
  }

export const deleteClosetRecord =
  (key: ClosetKey, id: string) =>
  (data: AppData): AppData => ({
    ...data,
    [key]: (data[key] ?? []).map((r) => (r.id === id ? { ...r, deleted: true, updatedAt: Date.now() } : r)),
  })

export function newBag(): Draft<GearBag> {
  return { id: crypto.randomUUID(), number: '', swimmerId: null, finSize: '', finNumber: '', paddleSize: '', paddleNumber: '', kickboard: false, pullBuoy: false, givenOn: null, notes: '' }
}

const changeBag =
  (id: string, change: Partial<GearBag>) =>
  (data: AppData): AppData => ({
    ...data,
    bags: (data.bags ?? []).map((b) => (b.id === id ? { ...b, ...change, updatedAt: Date.now() } : b)),
  })

// The coach handed the bag to its swimmer, so it moves to Lent out.
export const giveBag = (id: string, givenOn: string = today()) => changeBag(id, { givenOn })

// The swimmer brought the bag back: it's free for the next swimmer.
export const returnBag = (id: string) => changeBag(id, { givenOn: null, swimmerId: null })

// Bags with a current swimmer, split into handed over (lent out) and not yet.
export function bagsBySwimmerState(data: AppData): { toGive: GearBag[]; given: GearBag[] } {
  const live = new Set(data.swimmers.filter((s) => !s.deleted).map((s) => s.id))
  const assigned = sortBags(data.bags ?? []).filter((b) => b.swimmerId && live.has(b.swimmerId))
  return { toGive: assigned.filter((b) => !b.givenOn), given: assigned.filter((b) => b.givenOn) }
}

// "Fins 9 #11 · Paddles M #21 · Kickboard · Pull buoy"
export function bagContents(b: GearBag): string {
  const fins = [b.finSize && `size ${b.finSize}`, b.finNumber && `#${b.finNumber}`].filter(Boolean).join(' ')
  const paddles = [b.paddleSize, b.paddleNumber && `#${b.paddleNumber}`].filter(Boolean).join(' ')
  return [fins && `Fins ${fins}`, paddles && `Paddles ${paddles}`, b.kickboard && 'Kickboard', b.pullBuoy && 'Pull buoy'].filter(Boolean).join(' · ')
}

export function newSupply(): Draft<SupplyItem> {
  return { id: crypto.randomUUID(), name: '', quantity: 1, size: '', number: '', notes: '' }
}

export function newShoppingItem(): Draft<ShoppingItem> {
  return { id: crypto.randomUUID(), item: '', size: '', quantity: 1, notes: '', done: false }
}

// Bags in number order (numbers first, then anything else).
export function sortBags(bags: GearBag[]): GearBag[] {
  return bags
    .filter((b) => !b.deleted)
    .sort((a, b) => (Number(a.number) || Infinity) - (Number(b.number) || Infinity) || a.number.localeCompare(b.number))
}

export function sortSupplies(items: SupplyItem[]): SupplyItem[] {
  return items.filter((i) => !i.deleted).sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size, undefined, { numeric: true }))
}

// Still to buy first, then bought.
export function sortShopping(items: ShoppingItem[]): ShoppingItem[] {
  return items.filter((i) => !i.deleted).sort((a, b) => Number(a.done) - Number(b.done) || a.item.localeCompare(b.item))
}

// What a bag is missing, worded like the coaches' own notes ("Needs pull
// buoy"). Skips anything the bag's notes already say.
export function missingPieces(
  bag: Pick<GearBag, 'finSize' | 'paddleSize' | 'kickboard' | 'pullBuoy' | 'notes'> & Partial<Pick<GearBag, 'finNumber' | 'paddleNumber'>>,
): string[] {
  const missing = [
    !bag.finSize && 'Needs fins',
    bag.finSize && !bag.finNumber?.trim() && 'Missing fin number',
    !bag.paddleSize && 'Needs paddles',
    bag.paddleSize && !bag.paddleNumber?.trim() && 'Missing paddle number',
    !bag.kickboard && 'Needs kickboard',
    !bag.pullBuoy && 'Needs pull buoy',
  ].filter((m): m is string => Boolean(m))
  const notes = bag.notes.toLowerCase()
  return missing.filter((m) => !notes.includes(m.toLowerCase()))
}

// How many of each inventory line are free for one bag: what's left in the
// closet with every other bag counted, so a bag can keep what it already has.
export function roomForBag(data: AppData, bagId: string): Map<string, number> {
  const others = (data.bags ?? []).filter((b) => b.id !== bagId)
  const room = new Map<string, number>()
  for (const summary of summarizeGear(data.gear, data.swimmers, data.loans, teamFinSizes(data), others)) {
    for (const line of summary.lines) room.set(line.itemId, line.available)
  }
  return room
}

// The pieces this bag would take that the team doesn't have free.
export function overLimit(data: AppData, bag: Omit<GearBag, 'updatedAt'>): string[] {
  const room = roomForBag(data, bag.id)
  const over: string[] = []
  for (const itemId of bagUsage([bag]).keys()) {
    if ((room.get(itemId) ?? 0) < 1) {
      const [type, size] = itemId.split(':')
      const label = { gearBag: 'gear bags', fins: 'fins', paddles: 'paddles', kickboard: 'kickboards', pullBuoy: 'pull buoys' }[type] ?? type
      over.push(size ? `${label} in size ${size}` : label)
    }
  }
  return over
}

export type BagPiece = 'fins' | 'paddles'

const PIECE_FIELDS = {
  fins: ['finSize', 'finNumber'],
  paddles: ['paddleSize', 'paddleNumber'],
} as const satisfies Record<BagPiece, readonly [keyof GearBag, keyof GearBag]>

// Trade one piece (size and number together) between two bags. Totals don't
// change, so this works even when nothing is free in the closet.
export function swapBagPiece<A extends Draft<GearBag>, B extends Draft<GearBag>>(a: A, b: B, piece: BagPiece): [A, B] {
  const [size, number] = PIECE_FIELDS[piece]
  return [
    { ...a, [size]: b[size], [number]: b[number] },
    { ...b, [size]: a[size], [number]: a[number] },
  ]
}

// Other bags a piece can be traded with: every live bag except this one,
// skipping bags where neither side has that piece.
export function swapCandidates(bags: GearBag[], bag: Draft<GearBag>, piece: BagPiece): GearBag[] {
  const [size] = PIECE_FIELDS[piece]
  return sortBags(bags).filter((b) => b.id !== bag.id && (b[size] || bag[size]))
}
