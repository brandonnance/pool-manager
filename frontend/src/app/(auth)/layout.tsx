import { Wordmark } from '@/components/brand/wordmark'

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-desk">
      <div className="pad-binding" />
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="rounded-md border border-rule bg-paper px-6 py-8 shadow-sheet sm:px-8">
            <div className="flex justify-center border-b-4 border-double border-ink pb-5">
              <Wordmark size="lg" />
            </div>
            {children}
          </div>
          <p className="mt-6 text-center text-sm text-ink-muted">
            Squares, pick&apos;em, and bracket pools for your group.
          </p>
        </div>
      </div>
    </div>
  )
}
