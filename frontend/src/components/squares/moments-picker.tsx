'use client'

import { useId } from 'react'
import { Check } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { MOMENTS, MOMENT_LABEL, type Moment } from '@/lib/squares/win-moments'
import { cn } from '@/lib/utils'

export interface MomentsChoice {
  moments: Moment[]
  everyScore: boolean
}

/** When a one-game pool picks a winner: tap the quarters that count. The final always does. */
export function MomentsPicker({ value, onChange, disabled = false }: {
  value: MomentsChoice
  onChange: (value: MomentsChoice) => void
  disabled?: boolean
}) {
  const id = useId()
  const toggle = (moment: Moment) =>
    onChange({ ...value, moments: MOMENTS.filter((m) => (m === moment ? !value.moments.includes(m) : value.moments.includes(m))) })

  return (
    <fieldset aria-describedby={`${id}-note`}>
      <legend className="mb-2 text-sm font-medium">When is a winner picked?</legend>
      <div className="grid grid-cols-4 gap-2">
        {MOMENTS.map((m) => {
          const chosen = value.moments.includes(m)
          return (
            <button
              key={m}
              type="button"
              aria-pressed={chosen}
              disabled={disabled || m === 'final'}
              onClick={() => toggle(m)}
              className={cn(
                'flex min-h-11 items-center justify-center gap-1 rounded-lg border px-1 text-sm font-medium transition-colors disabled:cursor-default',
                chosen ? 'border-primary bg-primary/10' : 'border-border text-ink-muted enabled:hover:border-ink'
              )}
            >
              {chosen && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
              {MOMENT_LABEL[m]}
            </button>
          )
        })}
      </div>
      <p id={`${id}-note`} className="mt-1.5 text-xs text-muted-foreground">The final score always counts.</p>
      <div className="flex min-h-11 items-center gap-2">
        <Checkbox id={`${id}-every`} checked={value.everyScore} disabled={disabled} onCheckedChange={(on) => onChange({ ...value, everyScore: on === true })} />
        <label htmlFor={`${id}-every`} className={cn('flex min-h-11 flex-1 items-center text-sm', !disabled && 'cursor-pointer')}>Also every time the score changes</label>
      </div>
    </fieldset>
  )
}
