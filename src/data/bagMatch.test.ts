import { describe, expect, it } from 'vitest'
import { setGearQuantity } from './actions'
import { assignToBag, exactBagsFor, ownGear, recommendSwimmers, swimmersWithoutBags } from './bagMatch'
import { newBag, saveClosetRecord } from './closet'
import { emptyData } from './localStore'
import { withSwimmerDefaults } from './merge'
import type { AppData, GearBag, Swimmer } from './types'

const swimmer = (id: string, finSize: string | null, paddleSize: 'S' | 'M' | 'L' | null, gearNotes = ''): Swimmer =>
  withSwimmerDefaults({ id, updatedAt: 1, firstName: id, lastName: '', active: true, finSize, paddleSize, gearNotes })

function setup() {
  let data: AppData = emptyData()
  data = setGearQuantity('gearBag', 3)(data)
  data = setGearQuantity('fins:9', 1)(data)
  data = setGearQuantity('fins:10', 2)(data)
  data = setGearQuantity('fins:11', 1)(data)
  data = setGearQuantity('paddles:M', 3)(data)
  data = { ...data, swimmers: [swimmer('Ana', '9', 'M'), swimmer('Ben', '10', 'M'), swimmer('Cal', '11', 'L'), swimmer('Dee', null, null), swimmer('Eli', '12', 'S', 'Already has fins & paddles'), swimmer('Fay', '9', 'M')] }
  const bag = { ...newBag(), number: '1', finSize: '9', finNumber: '4', paddleSize: 'M', paddleNumber: '2' }
  data = saveClosetRecord('bags', bag)(data)
  data = saveClosetRecord('bags', { ...newBag(), number: '2', finSize: '10', paddleSize: 'M', swimmerId: 'Fay' })(data)
  return { data, bag }
}

describe('recommending swimmers for a bag', () => {
  it('reads gear the swimmer already has from their notes', () => {
    expect(ownGear('Already has fins & paddles')).toEqual({ fins: true, paddles: true })
    expect(ownGear('Has own paddles\nNeeds fins')).toEqual({ fins: false, paddles: true })
    expect(ownGear('Needs fins')).toEqual({ fins: false, paddles: false })
  })

  it('lists active swimmers without a bag', () => {
    const { data } = setup()
    expect(swimmersWithoutBags(data).map((s) => s.id)).toEqual(['Ana', 'Ben', 'Cal', 'Dee', 'Eli'])
  })

  it('puts exact matches first, then one switch, and says what to switch', () => {
    const { data, bag } = setup()
    const matches = recommendSwimmers(data, bag)
    const byId = Object.fromEntries(matches.map((m) => [m.swimmer.id, m]))
    expect(matches[0].swimmer.id).toBe('Ana')
    expect(byId.Eli).toMatchObject({ swaps: [], spare: ['fins', 'paddles'] })
    expect(matches[1].swimmer.id).toBe('Eli')
    expect(byId.Ben.swaps).toEqual([{ piece: 'fins', from: '9', to: '10', inCloset: true }])
    // No large paddles in the closet.
    expect(byId.Cal.swaps).toEqual([
      { piece: 'fins', from: '9', to: '11', inCloset: true },
      { piece: 'paddles', from: 'M', to: 'L', inCloset: false },
    ])
    expect(byId.Dee.unknown).toEqual(['fins', 'paddles'])
    expect(matches.map((m) => m.swimmer.id).indexOf('Ben')).toBeLessThan(matches.map((m) => m.swimmer.id).indexOf('Cal'))
  })

  it('assigns the swimmer and makes the switches the closet covers', () => {
    const { data, bag } = setup()
    const cal = recommendSwimmers(data, bag).find((m) => m.swimmer.id === 'Cal')!
    const next = assignToBag(bag, cal) as GearBag
    expect(next).toMatchObject({ swimmerId: 'Cal', finSize: '11', finNumber: '', paddleSize: 'M', paddleNumber: '2' })
  })

  it('finds free bags that fit a swimmer exactly', () => {
    const { data } = setup()
    const bags = data.bags
    expect(exactBagsFor(data, data.swimmers[0], bags).map((b) => b.number)).toEqual(['1'])
    expect(exactBagsFor(data, data.swimmers[1], bags)).toEqual([])
    expect(exactBagsFor(data, data.swimmers[3], bags)).toEqual([])
  })
})
