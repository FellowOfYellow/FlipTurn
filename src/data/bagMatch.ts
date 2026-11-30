import { roomForBag } from './closet'
import { activeSwimmers, gearItemId } from './gear'
import type { AppData, GearBag, Swimmer } from './types'

// Matching swimmers who have no gear bag to bags that have no swimmer, by fin
// and paddle size. Kickboards and pull buoys are one size, so they never
// decide a match.

type Draft<T> = Omit<T, 'updatedAt'>
type Piece = 'fins' | 'paddles'

// What a swimmer still needs from a bag: a size, or null when they bring their
// own (from gear notes like "Already has fins & paddles"). A size of '' means
// the swimmer has no size recorded.
export interface SwimmerNeeds {
  fins: string | null
  paddles: string | null
}

const OWNS = /already ha(s|ve)|has (their |his |her )?own|owns|brings? (their |his |her )?own/i

// Reads gear notes like "Already has fins & paddles" or "Has own paddles".
// Only lines that say the swimmer has the gear count, so "Needs fins" doesn't.
export function ownGear(notes: string): Record<Piece, boolean> {
  const lines = notes.split('\n').filter((line) => OWNS.test(line))
  return {
    fins: lines.some((line) => /\bfins?\b/i.test(line)),
    paddles: lines.some((line) => /\bpaddles?\b/i.test(line)),
  }
}

export function swimmerNeeds(swimmer: Swimmer): SwimmerNeeds {
  const own = ownGear(swimmer.gearNotes ?? '')
  return {
    fins: own.fins ? null : (swimmer.finSize ?? ''),
    paddles: own.paddles ? null : (swimmer.paddleSize ?? ''),
  }
}

// Active swimmers who aren't assigned to any gear bag, by name.
export function swimmersWithoutBags(data: AppData): Swimmer[] {
  const assigned = new Set((data.bags ?? []).filter((b) => !b.deleted && b.swimmerId).map((b) => b.swimmerId))
  return activeSwimmers(data.swimmers)
    .filter((s) => !assigned.has(s.id))
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`))
}

// A bag nobody uses: no swimmer, or one who was deleted or made inactive.
export function isFreeBag(data: AppData, bag: Pick<GearBag, 'swimmerId'>): boolean {
  if (!bag.swimmerId) return true
  const who = data.swimmers.find((s) => s.id === bag.swimmerId)
  return !who || Boolean(who.deleted) || !who.active
}

// One piece to change so the bag fits the swimmer.
export interface Swap {
  piece: Piece
  // '' when the bag has none of this piece yet.
  from: string
  to: string
  // A free one in the new size is in the closet.
  inCloset: boolean
}

export interface BagMatch {
  swimmer: Swimmer
  swaps: Swap[]
  // Sizes the swimmer has no record of, so the match is a guess.
  unknown: Piece[]
  // Pieces in the bag the swimmer doesn't need because they have their own.
  spare: Piece[]
}

export const isExact = (m: BagMatch) => m.swaps.length === 0 && m.unknown.length === 0 && m.spare.length === 0

// How well each swimmer without a bag fits this bag: exact matches first, then
// the ones that need one piece switched, then two. Swimmers who bring their own
// gear rank just below exact matches so a full bag goes to someone who needs
// it, and swimmers with no sizes on file come after the one-switch matches.
export function recommendSwimmers(data: AppData, bag: Draft<GearBag>): BagMatch[] {
  const room = roomForBag(data, bag.id)
  const matches = swimmersWithoutBags(data).map((swimmer) => {
    const needs = swimmerNeeds(swimmer)
    const swaps: Swap[] = []
    const unknown: Piece[] = []
    const spare: Piece[] = []
    for (const piece of ['fins', 'paddles'] as const) {
      const want = needs[piece]
      const have = piece === 'fins' ? bag.finSize : bag.paddleSize
      if (want === null) {
        if (have) spare.push(piece)
        continue
      }
      if (want === '') {
        unknown.push(piece)
        continue
      }
      if (want !== have) swaps.push({ piece, from: have, to: want, inCloset: (room.get(gearItemId(piece, want)) ?? 0) > 0 })
    }
    return { swimmer, swaps, unknown, spare }
  })
  const rank = (m: BagMatch) => m.swaps.length * 10 + m.swaps.filter((s) => !s.inCloset).length * 3 + m.unknown.length * 6 + m.spare.length * 2
  return matches.sort((a, b) => rank(a) - rank(b))
}

// The bag with the swimmer in it and every swap that the closet can cover
// made. A swapped piece is a different physical piece, so its number is
// cleared for the coach to fill in.
export function assignToBag(bag: Draft<GearBag>, match: BagMatch): Draft<GearBag> {
  const next = { ...bag, swimmerId: match.swimmer.id }
  for (const swap of match.swaps) {
    if (!swap.inCloset) continue
    if (swap.piece === 'fins') Object.assign(next, { finSize: swap.to, finNumber: '' })
    else Object.assign(next, { paddleSize: swap.to, paddleNumber: '' })
  }
  return next
}

// Free bags that fit a swimmer with nothing to switch, in number order.
export function exactBagsFor(data: AppData, swimmer: Swimmer, bags: GearBag[]): GearBag[] {
  const needs = swimmerNeeds(swimmer)
  if (needs.fins === '' || needs.paddles === '') return []
  return bags.filter(
    (b) => isFreeBag(data, b) && (needs.fins === null || needs.fins === b.finSize) && (needs.paddles === null || needs.paddles === b.paddleSize),
  )
}
