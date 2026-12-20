import type { PoolTypes } from '@/lib/site-settings'

/** The kinds of pool the create-pool window can make, in the order its cards show them */
export type CreatablePoolType = 'squares' | 'bowl_buster' | 'nfl_desperation' | 'golf' | 'march_madness'

export interface PoolTypeCard {
  type: CreatablePoolType
  name: string
  line: string
  /** False when Site Settings has it switched off: the card shows, greyed, as Coming soon */
  available: boolean
}

const CARDS: Omit<PoolTypeCard, 'available'>[] = [
  { type: 'squares', name: 'Squares', line: 'A 10×10 grid; the score picks the winning square' },
  { type: 'bowl_buster', name: 'Bowl Buster', line: 'Pick the winner of every bowl and the playoff' },
  { type: 'nfl_desperation', name: 'NFL Desperation', line: 'One pick a week, all or nothing' },
  { type: 'golf', name: 'Golf', line: 'Pick golfers by tier' },
  { type: 'march_madness', name: 'March Madness blind draw', line: 'Each player is dealt a team' },
]

/** One card per kind of pool: the ones that can be made first, then the ones coming soon */
export function poolTypeCards(enabled: PoolTypes): PoolTypeCard[] {
  const cards = CARDS.map(card => ({ ...card, available: enabled[card.type] }))
  return [...cards.filter(c => c.available), ...cards.filter(c => !c.available)]
}

export function poolTypeName(type: CreatablePoolType): string {
  return CARDS.find(c => c.type === type)!.name
}

const PREFIX: Record<CreatablePoolType, string | null> = {
  squares: '/view/',
  bowl_buster: '/bowls/',
  nfl_desperation: '/desperation/',
  march_madness: '/view/mm/',
  golf: null,
}

/** Where a pool of this kind is shared; null when it has no link of its own */
export function linkPrefix(type: CreatablePoolType): string | null {
  return PREFIX[type]
}

const HELP: Record<CreatablePoolType, string> = {
  squares: 'Anyone with this link can see the grid.',
  bowl_buster: 'Players fill out their picks at this link.',
  nfl_desperation: 'Players join at this link and each get their own private link.',
  march_madness: 'Anyone with this link can see the bracket.',
  golf: '',
}

/** One line under the link saying what it is for */
export function linkHelp(type: CreatablePoolType): string {
  return HELP[type]
}

/** The example in the Pool name box */
export function namePlaceholder(type: CreatablePoolType, squaresEventType: string, year: number): string {
  if (type === 'squares') {
    if (squaresEventType === 'single_game') return `Super Bowl Squares ${year}`
    if (squaresEventType === 'march_madness') return `March Madness Squares ${year}`
    if (squaresEventType === 'custom') return `Playoff Squares ${year}`
    return `NFL Playoff Squares ${year}`
  }
  if (type === 'golf') return `Masters ${year}`
  return `${poolTypeName(type)} ${year}`
}
