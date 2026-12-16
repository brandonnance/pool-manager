'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'

/** Shown when the board can't be read. Better no board than one with missing picks or zeros. */
export default function PlayerPageError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('[nd/player-page]', error.digest ?? error.message)
  }, [error])

  return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-bold">We couldn&apos;t load your picks</h1>
      <p className="mt-2 text-muted-foreground">
        This is usually brief. Anything you already saved is safe.
      </p>
      <Button className="mt-6 h-11" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </main>
  )
}
