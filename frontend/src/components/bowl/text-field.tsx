import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { targetId, type SheetField } from '@/lib/bowl/sheet-view'

/** Uppercase field label on the ruled form ("Your name", "Your champion"). */
export const fieldLabelClass = 'text-xs font-semibold uppercase leading-none tracking-[0.06em] text-ink-muted'

/**
 * A labelled 44px input with 16px text at every width (16px keeps iOS from zooming the
 * page on focus). Help text and the error, when there is one, are tied to the input.
 */
export function TextField({
  field,
  label,
  value,
  onChange,
  help,
  error,
  className,
  ...input
}: {
  field: SheetField
  label: string
  value: string
  onChange: (value: string) => void
  help?: string
  error?: string
  className?: string
} & Omit<React.ComponentProps<'input'>, 'id' | 'value' | 'onChange' | 'className'>) {
  const id = targetId({ kind: 'field', field })
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  const describedBy = [help && helpId, error && errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={className ?? 'min-w-0'}>
      <Label htmlFor={id} className={`mb-1.5 block ${fieldLabelClass}`}>
        {label}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="h-11 text-base md:h-11 md:text-base"
        {...input}
      />
      {help && <p id={helpId} className="mt-1 text-xs text-ink-muted">{help}</p>}
      {error && <p id={errorId} className="mt-1 text-sm text-stamp">{error}</p>}
    </div>
  )
}
