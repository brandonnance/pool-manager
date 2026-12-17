import { MyLinksForm } from './my-links-form'

/** The first thing on the front page and the sign-up page: most people who land there only want their picks. */
export function PlayersStartHere({ as: Heading = 'h2' }: { as?: 'h1' | 'h2' }) {
  return (
    <section className="space-y-4">
      <div>
        <Heading className="font-display text-4xl leading-none">Playing in a pool?</Heading>
        <p className="mt-2 text-sm text-ink-muted">
          You don’t need an account. If you’ve already entered, we’ll email you the private links to your picks.
        </p>
      </div>
      <MyLinksForm />
      <p className="text-sm text-ink-muted">
        New to a pool, or playing Squares? Use the link from whoever runs your pool.
      </p>
    </section>
  )
}
