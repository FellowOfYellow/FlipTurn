import { describe, expect, it } from 'vitest'
import { lendGear, setGearQuantity } from './actions'
import { bagsBySwimmerState, giveBag, missingPieces, newBag, overLimit, returnBag, saveClosetRecord, swapBagPiece, swapCandidates } from './closet'
import { mergeData, withSwimmerDefaults } from './merge'
import { summarizeGear } from './gear'
import { emptyData } from './localStore'

function setup() {
  let data = emptyData()
  data = setGearQuantity('gearBag', 2)(data)
  data = setGearQuantity('fins:9', 1)(data)
  data = setGearQuantity('paddles:M', 2)(data)
  data = setGearQuantity('pullBuoy', 1)(data)
  const bag = { ...newBag(), number: '1', finSize: '9', paddleSize: 'M', pullBuoy: true }
  return { data: saveClosetRecord('bags', bag)(data), bag }
}

describe('gear bags and inventory limits', () => {
  it('counts what is packed in bags against the totals', () => {
    const { data } = setup()
    const lines = Object.fromEntries(summarizeGear(data.gear, data.swimmers, data.loans, ['9'], data.bags).flatMap((s) => s.lines.map((l) => [l.itemId, l])))
    expect(lines.gearBag).toMatchObject({ inventory: 2, inBags: 1, available: 1 })
    expect(lines['fins:9']).toMatchObject({ inBags: 1, available: 0 })
    expect(lines.pullBuoy.available).toBe(0)
    expect(lines.kickboard.inBags).toBe(0)
  })

  it('blocks a bag that would take more than the team owns', () => {
    const { data, bag } = setup()
    expect(overLimit(data, bag)).toEqual([])
    const second = { ...newBag(), number: '2', finSize: '9', paddleSize: 'M', pullBuoy: true }
    expect(overLimit(data, second)).toEqual(['fins in size 9', 'pull buoys'])
    expect(overLimit(data, { ...second, finSize: '', pullBuoy: false })).toEqual([])
    const full = saveClosetRecord('bags', { ...second, finSize: '', pullBuoy: false })(data)
    expect(overLimit(full, { ...newBag(), number: '3' })).toEqual(['gear bags'])
  })

  it('counts gear lent out against what a bag can take', () => {
    const { data } = setup()
    const lent = lendGear('s1', ['paddles:M'])(data)
    expect(overLimit(lent, { ...newBag(), paddleSize: 'M' })).toEqual(['paddles in size M'])
  })

  it('lists what a bag is missing, skipping what its notes already say', () => {
    expect(missingPieces({ finSize: '9', finNumber: '1', paddleSize: '', kickboard: false, pullBuoy: false, notes: 'Needs pull buoy' })).toEqual([
      'Needs paddles',
      'Needs kickboard',
    ])
    expect(missingPieces({ finSize: '9', finNumber: '4', paddleSize: 'M', paddleNumber: '2', kickboard: true, pullBuoy: true, notes: '' })).toEqual([])
    expect(missingPieces({ finSize: '9', finNumber: '', paddleSize: 'M', paddleNumber: ' ', kickboard: true, pullBuoy: true, notes: '' })).toEqual([
      'Missing fin number',
      'Missing paddle number',
    ])
  })
})

describe('handing out gear bags', () => {
  it('moves a bag to lent out when given and frees it when returned', () => {
    const start = setup()
    const bag = start.bag
    let data = start.data
    data = { ...data, swimmers: [withSwimmerDefaults({ id: 's1', updatedAt: 1, firstName: 'Ana', lastName: '', active: true })] }
    data = saveClosetRecord('bags', { ...bag, swimmerId: 's1' })(data)
    expect(bagsBySwimmerState(data).toGive.map((b) => b.id)).toEqual([bag.id])

    data = giveBag(bag.id, '2026-11-30')(data)
    expect(bagsBySwimmerState(data)).toMatchObject({ toGive: [], given: [{ id: bag.id, givenOn: '2026-11-30' }] })

    data = returnBag(bag.id)(data)
    expect(data.bags[0]).toMatchObject({ swimmerId: null, givenOn: null })
    expect(bagsBySwimmerState(data)).toEqual({ toGive: [], given: [] })
  })

  it('clears the given date when the bag goes to someone else', () => {
    const start = setup()
    const bag = start.bag
    let data = start.data
    data = saveClosetRecord('bags', { ...bag, swimmerId: 's1' })(data)
    data = giveBag(bag.id, '2026-11-30')(data)
    data = saveClosetRecord('bags', { ...data.bags[0], notes: 'Torn strap' })(data)
    expect(data.bags[0].givenOn).toBe('2026-11-30')
    data = saveClosetRecord('bags', { ...data.bags[0], swimmerId: 's2' })(data)
    expect(data.bags[0].givenOn).toBeNull()
  })

  it('keeps an edit to a lent-out bag when the older Drive copy syncs back', () => {
    const start = setup()
    let data = saveClosetRecord('bags', { ...start.bag, swimmerId: 's1' })(start.data)
    data = giveBag(start.bag.id, '2026-11-30')(data)
    const onDrive = { ...data, bags: data.bags.map((b) => ({ ...b, updatedAt: b.updatedAt - 1000 })) }
    data = saveClosetRecord('bags', { ...data.bags[0], finNumber: '42', notes: 'New strap' })(data)
    const merged = mergeData(data, onDrive)
    expect(merged.bags[0]).toMatchObject({ finNumber: '42', notes: 'New strap', swimmerId: 's1', givenOn: '2026-11-30' })
  })
})

describe('switching gear between bags', () => {
  it('trades size and number for one piece only', () => {
    const a = { ...newBag(), number: '1', finSize: '9', finNumber: '11', paddleSize: 'M', paddleNumber: '21' }
    const b = { ...newBag(), number: '2', finSize: '7', finNumber: '4', paddleSize: 'L', paddleNumber: '30' }
    const [a2, b2] = swapBagPiece(a, b, 'fins')
    expect(a2).toMatchObject({ finSize: '7', finNumber: '4', paddleSize: 'M', paddleNumber: '21' })
    expect(b2).toMatchObject({ finSize: '9', finNumber: '11', paddleSize: 'L', paddleNumber: '30' })
    const [a3, b3] = swapBagPiece(a, b, 'paddles')
    expect(a3).toMatchObject({ finSize: '9', paddleSize: 'L', paddleNumber: '30' })
    expect(b3).toMatchObject({ finSize: '7', paddleSize: 'M', paddleNumber: '21' })
  })

  it('stays within inventory when nothing is free', () => {
    let data = emptyData()
    data = setGearQuantity('gearBag', 2)(data)
    data = setGearQuantity('fins:9', 1)(data)
    data = setGearQuantity('fins:7', 1)(data)
    const a = { ...newBag(), number: '1', finSize: '9' }
    const b = { ...newBag(), number: '2', finSize: '7' }
    data = saveClosetRecord('bags', b)(saveClosetRecord('bags', a)(data))
    const [a2, b2] = swapBagPiece(a, b, 'fins')
    const after = saveClosetRecord('bags', b2)(data)
    expect(overLimit(after, a2)).toEqual([])
  })

  it('offers other bags that have the piece, or any bag when this one has it', () => {
    const a = { ...newBag(), number: '1', finSize: '' }
    const withFins = { ...newBag(), number: '2', finSize: '9', updatedAt: 1 }
    const empty = { ...newBag(), number: '3', updatedAt: 1 }
    const bags = [{ ...a, updatedAt: 1 }, withFins, empty]
    expect(swapCandidates(bags, a, 'fins').map((b) => b.number)).toEqual(['2'])
    expect(swapCandidates(bags, { ...a, finSize: '7' }, 'fins').map((b) => b.number)).toEqual(['2', '3'])
  })
})
