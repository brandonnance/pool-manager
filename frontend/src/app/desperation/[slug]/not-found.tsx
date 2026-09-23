'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Wordmark } from '@/components/brand/wordmark'

/** A bad or cut-off private link: point the player at the re-send form. */
export default function DesperationNotFound() {
  const { slug } = useParams<{ slug: string }>()
  return (
    <div className="flex min-h-dvh flex-col bg-desk">
      <div className="pad-binding" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-md border border-rule bg-paper px-6 py-8 text-center shadow-sheet sm:px-8">
          <div className="flex justify-center border-b-4 border-double border-ink pb-5">
            <Wordmark />
          </div>
          <h1 className="mt-6 font-display text-4xl leading-none">That link didn&apos;t work</h1>
          <p className="mt-3 text-ink-muted">
            Private pick links are long, and texts sometimes cut them off. Enter your email and we&apos;ll send yours again.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link href={`/desperation/${encodeURIComponent(slug)}`}>Email me my link</Link>
          </Button>
        </div>
      </main>
    </div>
  )
}
