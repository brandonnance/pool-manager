import { ChevronRight } from 'lucide-react'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import type { FieldErrors, SheetField } from '@/lib/bowl/sheet-view'
import { TextField } from './text-field'

type WhoField = Extract<SheetField, 'name' | 'email' | 'entryName'>

/** "Who's this for?": name, email, entry name, the honeypot, and how scoring works. */
export function WhoFields({
  values,
  errors,
  onChange,
  onBlur,
  trap,
  onTrap,
  className,
  lockedWho,
}: {
  values: Record<WhoField, string>
  errors: FieldErrors
  onChange: (field: WhoField, value: string) => void
  onBlur: (field: WhoField) => void
  /** The honeypot's value (never saved; sent as `trap`). */
  trap: string
  onTrap: (value: string) => void
  className: string
  /** Editing a saved entry: who it is for, as text. No name or email input, no honeypot. */
  lockedWho?: { name: string }
}) {
  const props = (field: WhoField) => ({
    field,
    value: values[field],
    error: errors[field],
    onChange: (v: string) => onChange(field, v),
    onBlur: () => onBlur(field),
  })

  return (
    <section aria-labelledby="who-heading" className={className}>
      <h2 id="who-heading" tabIndex={-1} className={`${sheetHeadingClass} outline-none`}>Who&apos;s this for?</h2>
      {lockedWho ? (
        <p className="mt-2 break-words font-semibold">Entry for {lockedWho.name}</p>
      ) : (
        <p className="mt-1 max-w-[70ch] text-sm text-ink-muted">
          Your picks are emailed back to you with a private link. Want more than one entry? Submit this one, then add
          another with the same email.
        </p>
      )}

      <div className="mt-4 grid items-start gap-3.5 min-[700px]:grid-cols-3">
        {!lockedWho && (
          <>
            <TextField
              {...props('name')} label="Your name"
              placeholder="e.g. Pat Smith" autoComplete="name" autoCapitalize="words" maxLength={60}
            />
            <TextField
              {...props('email')} label="Email"
              placeholder="e.g. pat@example.com" type="email" autoComplete="email" autoCapitalize="none"
              spellCheck={false} maxLength={254}
            />
          </>
        )}
        <TextField
          {...props('entryName')} label="Entry name"
          placeholder="e.g. Hail Mary Hank" autoComplete="off" autoCapitalize="words" maxLength={40}
        />
      </div>

      {/* Honeypot for bots: hidden from sight, from the keyboard and from assistive tech. Its name and
          label match nothing autofill or a password manager fills, and each manager is told to skip it. */}
      {!lockedWho && (
        <div aria-hidden="true" className="sr-only">
          <label htmlFor="bowl-trap">Leave this blank</label>
          <input
            id="bowl-trap" name="trap" type="text" tabIndex={-1} autoComplete="off"
            data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            value={trap} onChange={e => onTrap(e.target.value)}
          />
        </div>
      )}

      <details className="group mt-4 border-t border-rule pt-1 text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-bold [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          How scoring works
        </summary>
        <ul className="mb-1 list-disc space-y-1 pl-5 marker:text-ink-muted">
          <li className="max-w-[70ch]">Pick the winner of every game. Right, you gain the final margin. Wrong, you lose it.</li>
          <li className="max-w-[70ch]">
            Fill out the whole playoff bracket now. If a team you carried forward is already out, you lose that
            game&apos;s margin no matter who wins.
          </li>
          <li className="max-w-[70ch]">Most points after the national championship wins.</li>
        </ul>
      </details>
    </section>
  )
}
