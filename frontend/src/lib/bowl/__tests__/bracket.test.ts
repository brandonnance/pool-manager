import { describe, it, expect } from 'vitest'
import {
  pruneBracket,
  seedsComplete,
  slotForEvent,
  slotTeams,
  validateBracket,
  type Seeds,
  type SlotPicks,
} from '../bracket'

const seeds = {} as Seeds
for (let n = 1; n <= 12; n++) {
  seeds[n] = { id: 't' + n, abbr: 'T' + n, name: 'Team ' + n, rank: n, logo: null }
}

describe('bracket', () => {
  it('slotTeams', () => {
    expect(slotTeams('R1A', seeds, {})).toEqual(['t8', 't9'])
    expect(slotTeams('QFA', seeds, {})).toEqual(['t1', null])
    expect(slotTeams('QFA', seeds, { R1A: 't9' })).toEqual(['t1', 't9'])
    expect(slotTeams('SFA', seeds, { QFA: 't1', QFD: 't5' })).toEqual(['t1', 't5'])
    expect(slotTeams('SFB', seeds, { QFB: 't2' })).toEqual(['t2', null])
    expect(slotTeams('F', seeds, { SFA: 't1', SFB: 't2' })).toEqual(['t1', 't2'])
  })

  it('pruneBracket clears only picks that relied on the changed one', () => {
    const picks = { R1A: 't8', R1D: 't5', QFA: 't9', QFD: 't5', SFA: 't9' } as SlotPicks // R1A changed from t9 to t8
    expect(pruneBracket(seeds, picks)).toEqual({ R1A: 't8', R1D: 't5', QFD: 't5' })
  })

  it('validateBracket', () => {
    const full: SlotPicks = { R1A: 't8', R1B: 't7', R1C: 't6', R1D: 't5', QFA: 't1', QFB: 't2', QFC: 't3', QFD: 't5', SFA: 't1', SFB: 't2', F: 't1' }
    expect(validateBracket(seeds, full)).toEqual({ ok: true })
    expect(validateBracket(seeds, { ...full, F: undefined })).toEqual({ ok: false, slot: 'F', reason: 'missing' })
    expect(validateBracket(seeds, { ...full, QFB: 't10' })).toEqual({ ok: false, slot: 'QFB', reason: 'invalid' }) // picked t7 in R1B
  })

  it('slotForEvent', () => {
    expect(slotForEvent('r1', ['t8', 't9'], seeds)).toBe('R1A')
    expect(slotForEvent('r1', ['t5', 't12'], seeds)).toBe('R1D')
    expect(slotForEvent('qf', ['t1'], seeds)).toBe('QFA')
    expect(slotForEvent('qf', ['t10', 't2'], seeds)).toBe('QFB')
    expect(slotForEvent('sf', ['t5', 't1'], seeds)).toBe('SFA')
    expect(slotForEvent('sf', ['t10'], seeds)).toBe('SFB')
    expect(slotForEvent('final', [], seeds)).toBe('F')
    expect(slotForEvent('qf', [], seeds)).toBeNull()
    expect(slotForEvent('qf', ['t1', 't2'], seeds)).toBeNull()
    expect(slotForEvent('r1', ['t8', 't9'], {})).toBeNull()
  })

  it('seedsComplete', () => {
    expect(seedsComplete(seeds)).toBe(true)
    expect(seedsComplete({ ...seeds, 12: undefined as never })).toBe(false)
    expect(seedsComplete({ ...seeds, 12: seeds[11] })).toBe(false) // duplicate team
  })
})
