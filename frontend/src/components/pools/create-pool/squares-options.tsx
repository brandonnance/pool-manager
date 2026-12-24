'use client'

import type { UseFormReturn } from 'react-hook-form'
import type { CreatePoolValues } from '@/lib/form-schemas'
import { BOWL_SEASON_EVENT_TYPE } from '@/lib/squares/event-types'
import type { GridSize } from '@/lib/squares/grid-size'
import { Input } from '@/components/ui/input'
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

type EventType = CreatePoolValues['squaresEventType']
type ScoringMode = CreatePoolValues['scoringMode']

const GAMES: { value: EventType; name: string; line: string }[] = [
  { value: 'nfl_playoffs', name: 'NFL playoffs', line: 'All 13 playoff games' },
  { value: 'march_madness', name: 'March Madness', line: 'All 63 tournament games' },
  { value: 'single_game', name: 'One game', line: 'The Super Bowl or any single game' },
  { value: BOWL_SEASON_EVENT_TYPE, name: 'College football', line: 'The playoff, or every bowl too' },
]

const SCORING: { value: ScoringMode; name: string }[] = [
  { value: 'quarter', name: 'After each quarter' },
  { value: 'score_change', name: 'Each time the score changes' },
  { value: 'hybrid', name: 'Every score change and each quarter' },
]

const SIZES: { value: GridSize; line: string }[] = [
  { value: 10, line: '100 squares, one number each way' },
  { value: 5, line: '25 squares, two numbers each way' },
]

function Choice({ chosen, name, line, onClick }: { chosen: boolean; name: string; line: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={cn(
        'flex min-h-11 flex-col items-start rounded-lg border p-3 text-left transition-colors',
        chosen ? 'border-primary bg-primary/10' : 'border-border hover:border-ink'
      )}
    >
      <span className="text-sm font-medium">{name}</span>
      <span className="text-xs text-muted-foreground">{line}</span>
    </button>
  )
}

/** Step 2 for Squares: which games, the grid's size, and for one game, its name, teams and how winners are picked */
export function SquaresOptions({ form }: { form: UseFormReturn<CreatePoolValues> }) {
  const eventType = form.watch('squaresEventType')
  const gridSize = form.watch('gridSize')

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Which games?</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {GAMES.map((g) => (
            <Choice key={g.value} chosen={eventType === g.value} name={g.name} line={g.line}
              onClick={() => form.setValue('squaresEventType', g.value)} />
          ))}
        </div>
        {eventType === BOWL_SEASON_EVENT_TYPE && (
          <p className="text-xs text-muted-foreground">
            People can sign up right away. You choose the playoff alone or every bowl as well when you
            load the games from ESPN afterward.
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Grid size</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SIZES.map((s) => (
            <Choice key={s.value} chosen={gridSize === s.value} name={`${s.value}×${s.value}`} line={s.line}
              onClick={() => form.setValue('gridSize', s.value)} />
          ))}
        </div>
      </fieldset>

      {eventType === 'single_game' && (
        <>
          <FormField control={form.control} name="gameName" render={({ field }) => (
            <FormItem>
              <FormLabel>Game</FormLabel>
              <FormControl><Input placeholder="Super Bowl LXI" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <div className="grid grid-cols-2 gap-3">
            <FormField control={form.control} name="awayTeam" render={({ field }) => (
              <FormItem>
                <FormLabel>Away team</FormLabel>
                <FormControl><Input placeholder="Not known yet" {...field} /></FormControl>
              </FormItem>
            )} />
            <FormField control={form.control} name="homeTeam" render={({ field }) => (
              <FormItem>
                <FormLabel>Home team</FormLabel>
                <FormControl><Input placeholder="Not known yet" {...field} /></FormControl>
              </FormItem>
            )} />
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">You can add the teams later.</p>
          <FormField control={form.control} name="scoringMode" render={({ field }) => (
            <FormItem>
              <FormLabel>How winners are picked</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl><SelectTrigger className="w-full min-w-0"><SelectValue /></SelectTrigger></FormControl>
                <SelectContent>
                  {SCORING.map((s) => <SelectItem key={s.value} value={s.value}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </FormItem>
          )} />
        </>
      )}
    </div>
  )
}
