'use client'

import { useId, useState, type ComponentProps, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { cleanName, nameProblem } from '@/lib/pools/names'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface Props extends Pick<ComponentProps<typeof Button>, 'size' | 'className'> {
  what: 'pool' | 'organization'
  id: string
  name: string
}

/** Renames a pool or an organization. The database's row rules hold who may: its commissioners, or its admins. */
export function RenameButton({ what, id, name, size, className }: Props) {
  const router = useRouter()
  const field = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const value = typed ?? name
  const problem = nameProblem(value)
  const show = (open: boolean) => { setTyped(open ? name : null); setError(null) }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || problem || cleanName(value) === name) return
    setSaving(true)
    setError(null)
    try {
      const supabase = createClient()
      const row = { name: cleanName(value) }
      const { data, error } = what === 'pool'
        ? await supabase.from('pools').update(row).eq('id', id).select('id')
        : await supabase.from('organizations').update(row).eq('id', id).select('id')
      // A change the row rules refuse comes back as no rows and no error
      if (error || !data?.length) return setError(error?.message ?? 'Nothing was changed. Reload this page and try again.')
      toast.success(`Renamed to ${row.name}`)
      show(false)
      router.refresh()
    } catch {
      setError('Could not reach the site. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button variant="outline" size={size} className={className} aria-label={`Rename ${name}`} onClick={() => show(true)}>Rename</Button>
      <Dialog open={typed !== null} onOpenChange={show}>
        <DialogContent>
          <form onSubmit={save} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Rename this {what}</DialogTitle>
              <DialogDescription>
                {what === 'pool' ? 'Everyone in the pool sees the new name. The share link stays the same.' : 'Everyone in the organization sees the new name.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor={field}>Name</Label>
              <Input id={field} value={value} autoComplete="off" aria-invalid={problem !== null} aria-describedby={`${field}-problem`} onChange={(e) => setTyped(e.target.value)} />
              <p id={`${field}-problem`} className="text-sm text-stamp empty:hidden">{problem}</p>
            </div>
            {error && <p role="alert" className="text-sm text-stamp">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => show(false)}>Cancel</Button>
              <Button type="submit" disabled={saving || problem !== null || cleanName(value) === name}>{saving ? 'Saving...' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
