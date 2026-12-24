import { describe, it, expect } from 'vitest'
import { poolTypeCards, linkPrefix, linkHelp, namePlaceholder } from '../pool-type-choices'

const LIVE = { squares: true, bowl_buster: true, nfl_desperation: true, golf: false, march_madness: false }

describe('poolTypeCards', () => {
  it('lists the types that can be made first, then the ones coming soon', () => {
    const cards = poolTypeCards(LIVE)
    expect(cards.map(c => c.name)).toEqual(['Squares', 'Bowl Buster', 'NFL Desperation', 'Golf', 'March Madness blind draw'])
    expect(cards.map(c => c.available)).toEqual([true, true, true, false, false])
  })

  it('puts a type that is switched off after the ones that can be made', () => {
    const cards = poolTypeCards({ ...LIVE, bowl_buster: false })
    expect(cards.map(c => c.type)).toEqual(['squares', 'nfl_desperation', 'bowl_buster', 'golf', 'march_madness'])
    expect(cards.find(c => c.type === 'bowl_buster')?.available).toBe(false)
  })

  it('does not promise a 10×10 grid: a squares pool can be 5×5 too', () => {
    expect(poolTypeCards(LIVE)[0].line).toBe('A grid of squares; the score picks the winner')
  })

  it('gives every card one plain line', () => {
    for (const card of poolTypeCards(LIVE)) expect(card.line.length).toBeGreaterThan(10)
  })
})

describe('the link', () => {
  it('has the address each kind of pool is shared at', () => {
    expect(linkPrefix('squares')).toBe('/view/')
    expect(linkPrefix('bowl_buster')).toBe('/bowls/')
    expect(linkPrefix('nfl_desperation')).toBe('/desperation/')
    expect(linkPrefix('march_madness')).toBe('/view/mm/')
    expect(linkPrefix('golf')).toBeNull()
  })

  it('says what the link is for, in words', () => {
    expect(linkHelp('squares')).toMatch(/grid/)
    expect(linkHelp('bowl_buster')).toMatch(/picks/)
    expect(linkHelp('nfl_desperation')).toMatch(/private link/)
  })
})

describe('namePlaceholder', () => {
  it('uses the year it is given', () => {
    expect(namePlaceholder('bowl_buster', 'nfl_playoffs', 2027)).toBe('Bowl Buster 2027')
    expect(namePlaceholder('squares', 'single_game', 2027)).toMatch(/2027/)
    expect(namePlaceholder('squares', 'nfl_playoffs', 2031)).toMatch(/2031/)
  })
})
