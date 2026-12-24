import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { latestQuarterScore, momentsInWords, scoringModeFor, winMoments, type Moment } from '../win-moments'

const ALL: Moment[] = ['q1', 'halftime', 'q3', 'final']
const none = { q1_home_score: null, q1_away_score: null, halftime_home_score: null, halftime_away_score: null, q3_home_score: null, q3_away_score: null, home_score: null, away_score: null }

describe('which moments of one game have a winner', () => {
  it.each([
    ['quarter', ['final', 'halftime'], ['halftime', 'final']],
    ['hybrid', ALL, ALL],
    ['quarter', ['q3'], ['q3', 'final']], // the final counts whatever is stored
    ['score_change', ALL, ['final']], // an every-score pool made before there was a choice
    [null, ALL, ALL],
  ])('%s with %j counts %j', (scoring_mode, win_moments, counts) => {
    expect(winMoments({ scoring_mode, win_moments })).toEqual(counts)
  })

  it('refuses to guess when the column was not read', () => {
    expect(() => winMoments({ scoring_mode: 'quarter' } as never)).toThrow(/win_moments/)
  })

  it.each([
    [ALL, false, 'quarter'], [['final'], false, 'quarter'],
    [ALL, true, 'hybrid'], [['halftime', 'final'], true, 'hybrid'],
    [['final'], true, 'score_change'],
  ] as Array<[Moment[], boolean, string]>)('%j, every score %s, is saved as %s', (moments, every, mode) => {
    expect(scoringModeFor(moments, every)).toBe(mode)
    // and reads back as what was picked
    expect(winMoments({ scoring_mode: mode, win_moments: moments })).toEqual(moments)
  })

  it.each([
    [['final'], false, 'the final'], [['halftime', 'final'], false, 'halftime and the final'],
    [ALL, false, 'Q1, halftime, Q3 and the final'], [['q3', 'final'], true, 'every score, Q3 and the final'],
  ] as Array<[Moment[], boolean, string]>)('%j, every score %s, reads "%s"', (moments, every, words) => {
    expect(momentsInWords(moments, every)).toBe(words)
  })

  it('shows the latest score entered, and never calls a game being played final', () => {
    expect(latestQuarterScore({ ...none, status: 'scheduled' })).toBeNull()
    const half = { ...none, q1_home_score: 3, q1_away_score: 0, halftime_home_score: 10, halftime_away_score: 7, status: 'in_progress' }
    expect(latestQuarterScore(half)).toEqual({ home: 10, away: 7, period: 'Halftime' })
    expect(latestQuarterScore({ ...half, home_score: 14, away_score: 7 })).toEqual({ home: 14, away: 7, period: '' })
    expect(latestQuarterScore({ ...half, home_score: 14, away_score: 7, status: 'final' })).toEqual({ home: 14, away: 7, period: 'Final' })
  })

  it('no other file reads the stored column for itself', () => {
    const src = join(__dirname, '../../..')
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path)
      return /\.tsx?$/.test(name) ? [path] : []
    })
    expect(files(src).filter((f) => /\.win_moments\b/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(src.length + 1))).toEqual(['lib/squares/win-moments.ts'])
  })
})
