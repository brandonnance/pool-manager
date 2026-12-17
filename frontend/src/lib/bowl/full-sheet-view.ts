// Bowl Buster full sheet: the pure view logic behind its column heads and the game it opens at.
// No I/O; safe in the browser. Wording comes from board-view.ts and display-time.ts, a winner from
// scoring.ts.
import type { BoardGame } from './board'
import { gameStatusText, gameTitle, liveGames } from './board-view'
import type { Round } from './bracket'
import { fmtMonthDay } from '@/lib/display-time'
import { dayZone } from './format'
import { gameResult } from './scoring'

const ROUND_TAG: Record<Round, string | null> = { bowl: null, r1: 'Round 1', qf: 'Quarter', sf: 'Semi', final: 'Final' }

/** 'Round 1' | 'Quarter' | 'Semi' | 'Final' for a playoff round; null for a bowl. */
export const roundTag = (round: Round): string | null => ROUND_TAG[round]

export interface SheetHeadSide {
  /** 'ALA 27' once the game has a score, 'ALA' before it, 'TBD' while the team is unknown. */
  text: string
  /** The winner of a final game. */
  won: boolean
}

export interface SheetHead {
  id: string
  /** gameTitle: the column's `title`. */
  title: string
  tag: string | null
  /** Away first, as the scoreboard reads. */
  sides: [SheetHeadSide, SheetHeadSide]
  /** 'Void' | 'Final' | 'Q3 4:12' | 'Half' | '12/27' | 'Date TBD' */
  status: string
  live: boolean
}

/** Played or in play: the status line's wording; before kickoff: the game's date. */
function sheetStatus(game: BoardGame, timeZone: string): string {
  if (game.voided || game.status !== 'scheduled') return gameStatusText(game, timeZone)
  if (!game.kickoffAt) return 'Date TBD'
  return fmtMonthDay(game.kickoffAt, dayZone(game.kickoffTbd, timeZone))
}

/** A column head: round tag, both teams (with scores once there are any), then the status. */
export function sheetHead(game: BoardGame, timeZone: string): SheetHead {
  const winnerId = game.status === 'final' ? (gameResult(game)?.winnerId ?? null) : null
  const side = (team: BoardGame['home'], score: number | null): SheetHeadSide => ({
    text: !team ? 'TBD' : game.status === 'scheduled' || score === null ? team.abbr : `${team.abbr} ${score}`,
    won: team !== null && team.id === winnerId,
  })
  return {
    id: game.id,
    title: gameTitle(game),
    tag: roundTag(game.round),
    sides: [side(game.away, game.awayScore), side(game.home, game.homeScore)],
    status: sheetStatus(game, timeZone),
    live: game.status === 'in_progress' && !game.voided,
  }
}

/** Where the sheet opens: the first live game; with none live, the first game not final (voided ones skipped); null once all are final. */
export function sheetStartGameId(games: BoardGame[]): string | null {
  const [live] = liveGames(games)
  if (live) return live.id
  return games.find(g => !g.voided && g.status !== 'final')?.id ?? null
}
