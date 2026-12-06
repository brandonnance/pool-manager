/**
 * Commissioner controls that must not be able to damage a pool: today, locking
 * (drawing) the grid numbers.
 */
import type { createClient } from '@/lib/supabase/client'
import { generateGridNumbers } from './grid-generation'

/** A random number in [0, 1) from the platform's cryptographic source, not Math.random. */
export function secureRandom(): number {
  const buffer = new Uint32Array(1)
  crypto.getRandomValues(buffer)
  return buffer[0] / 2 ** 32
}

export type LockNumbersResult =
  | { ok: true }
  | { ok: false; alreadyLocked: boolean; error: string }

/**
 * Draw the grid numbers and lock them, once. The write only lands on a pool
 * whose numbers are not locked yet, so a second commissioner, a stale tab or a
 * double tap can never re-draw: every winner already recorded would otherwise
 * point at the wrong square.
 */
export async function lockNumbers(
  supabase: ReturnType<typeof createClient>,
  { sqPoolId, poolId }: { sqPoolId: string; poolId: string },
  draw: () => { rowNumbers: number[]; colNumbers: number[] } = () => generateGridNumbers(secureRandom)
): Promise<LockNumbersResult> {
  const { rowNumbers, colNumbers } = draw()

  const { data, error } = await supabase
    .from('sq_pools')
    .update({ numbers_locked: true, row_numbers: rowNumbers, col_numbers: colNumbers })
    .eq('id', sqPoolId)
    .not('numbers_locked', 'is', true)
    .select('id')

  if (error) return { ok: false, alreadyLocked: false, error: error.message }
  if (!data || data.length === 0) {
    return {
      ok: false,
      alreadyLocked: true,
      error: 'The numbers were already locked, so nothing was changed. Showing the locked grid.',
    }
  }

  // Squares are now playable: the pool is in progress
  const { error: poolError } = await supabase.from('pools').update({ status: 'locked' }).eq('id', poolId)
  if (poolError) {
    return {
      ok: false,
      alreadyLocked: false,
      error: `The numbers are locked, but the pool status did not update: ${poolError.message}`,
    }
  }
  return { ok: true }
}
