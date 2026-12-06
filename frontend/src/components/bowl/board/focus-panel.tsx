import { useId } from 'react'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import { ordinal, type FocusLine } from '@/lib/bowl/board-view'
import { LiveDot } from './game-strip'

export interface FocusSideView {
  abbr: string
  count: number
  /** '+7' / '−7' while one side leads, else null. */
  asItStands: string | null
}

export type FocusStateView =
  | { kind: 'score'; away: string; awayScore: number; home: string; homeScore: number; status: string; live: boolean }
  /** `at`: 'Sun 7:00 PM' (Central); null while the time is TBD. */
  | { kind: 'kickoff'; at: string | null }
  | { kind: 'status'; status: string }

export interface FocusView {
  title: string
  state: FocusStateView
  /** Away first. */
  sides: [FocusSideView, FocusSideView]
  /** focusLines: your entries on this game. */
  lines: FocusLine[]
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const verb = (n: number) => (n === 1 ? 'has' : 'have')

/** One game up close: its score, how the entries split on it, and where your entries stand. */
export function FocusPanel({ view }: { view: FocusView }) {
  const headingId = useId()
  const { state } = view
  return (
    <section aria-labelledby={headingId} className="border-b border-rule px-4 py-3.5">
      <h2 id={headingId} className={sheetHeadingClass}>{view.title}</h2>
      <p className="mt-1.5 max-w-[70ch] text-sm">
        {state.kind === 'score' ? (
          <>
            <b className="font-bold">{state.away} {state.awayScore}, {state.home} {state.homeScore}</b>
            {' · '}
            {state.live ? (
              <span className="font-bold text-stamp"><LiveDot />{state.status}</span>
            ) : (
              state.status
            )}
          </>
        ) : state.kind === 'kickoff' ? (
          state.at ? `Kicks off ${state.at} Central` : 'Kickoff time TBD'
        ) : (
          state.status
        )}
      </p>
      <p className="mt-1 max-w-[70ch] text-sm">
        {view.sides.map((side, i) => (
          <span key={i}>
            {i > 0 && ' · '}
            {count(side.count, 'entry', 'entries')} {verb(side.count)} <b className="font-bold">{side.abbr}</b>
            {side.asItStands && ` (${side.asItStands} as it stands)`}
          </span>
        ))}
      </p>
      {view.lines.map(line => (
        <p key={line.entryId} className="mt-2.5 max-w-[70ch] border-t border-rule pt-2.5 text-sm">
          <Sentence line={line} />
        </p>
      ))}
    </section>
  )
}

/** The mock's wording for one of your entries on this game. */
function Sentence({ line }: { line: FocusLine }) {
  const name = <span className="hl">{line.entryName}</span>
  if (line.kind === 'dead') {
    return <>{name} had {line.pickAbbr}, who are out. This entry loses this game&apos;s margin either way.</>
  }
  if (line.kind === 'none') {
    return <>{name} has no pick on this game.</>
  }
  return (
    <>
      {name} is {ordinal(line.rank)} and has <b className="font-bold">{line.pickAbbr}</b>.{' '}
      {line.ahead > 0 ? (
        <>
          Of the {count(line.ahead, 'entry', 'entries')} ahead,{' '}
          <b className="font-bold">{line.against} {verb(line.against)} {line.otherAbbr}</b>.{' '}
        </>
      ) : (
        'Nobody is ahead. '
      )}
      {line.pickAbbr} by 10 puts this entry {ordinal(line.ifPickBy10)}. {line.otherAbbr} by 10 drops it to{' '}
      {ordinal(line.ifOtherBy10)}.
    </>
  )
}
