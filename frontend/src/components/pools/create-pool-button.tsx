'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { createClient } from '@/lib/supabase/client'
import { getEnabledPoolTypes, getGamesTemplateForEventType, type PoolTypes } from '@/lib/site-settings'
import { formatSlugInput, generateSlugFromName, checkSlugAvailability as checkSlugAvail, type SlugTable } from '@/lib/slug'
import { bowlSeasonYear } from '@/lib/bowl/settings'
import { createPoolSchema, type CreatePoolValues } from '@/lib/form-schemas'
import { MOMENTS, scoringModeFor } from '@/lib/squares/win-moments'
import { linkPrefix, namePlaceholder, poolTypeCards, poolTypeName, type PoolTypeCard } from '@/lib/pools/pool-type-choices'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { TypeStep } from './create-pool/type-step'
import { PoolLinkField } from './create-pool/pool-link-field'
import { SquaresOptions } from './create-pool/squares-options'

interface CreatePoolButtonProps {
  orgId: string
  /** The button's text; "Create Pool" when left out */
  label?: string
  variant?: 'outline'
}

type PoolType = CreatePoolValues['poolType']

const DEFAULTS: CreatePoolValues = {
  name: '',
  poolType: 'squares',
  // Not asked in the window: a new squares pool counts reverse winners, switched on the Settings tab
  reverseScoring: true,
  squaresEventType: 'nfl_playoffs',
  winMoments: [...MOMENTS],
  everyScore: false,
  gridSize: 10,
  gameName: '',
  homeTeam: '',
  awayTeam: '',
  publicSlug: '',
}

const SLUG_TABLE: Partial<Record<PoolType, SlugTable>> = {
  squares: 'sq_pools',
  march_madness: 'mm_pools',
  nfl_desperation: 'nd_pools',
  bowl_buster: 'bowl_pools',
}

const AFTERWARD: Partial<Record<PoolType, string>> = {
  bowl_buster: 'The bowl schedule loads from ESPN after the pool is made.',
  nfl_desperation: 'NFL regular season only. The schedule loads from ESPN after the pool is made.',
}

/**
 * The create-pool window, in two steps: what kind of pool, then only what that kind needs.
 * Spec: docs/superpowers/specs/2026-12-20-create-pool-window-design.md
 */
export function CreatePoolButton({ orgId, label = 'Create Pool', variant }: CreatePoolButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [step, setStep] = useState<'type' | 'details'>('type')
  const [error, setError] = useState<string | null>(null)
  const [enabledPoolTypes, setEnabledPoolTypes] = useState<PoolTypes | null>(null)
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null)
  const [checkingSlug, setCheckingSlug] = useState(false)
  // Once the commissioner edits the link, the name no longer fills it in
  const [linkEdited, setLinkEdited] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const router = useRouter()

  const form = useForm<CreatePoolValues>({
    resolver: zodResolver(createPoolSchema),
    defaultValues: DEFAULTS,
  })

  const poolType = form.watch('poolType')
  const name = form.watch('name')
  const squaresEventType = form.watch('squaresEventType')
  const publicSlug = form.watch('publicSlug') ?? ''
  const slugError = form.formState.errors.publicSlug?.message
  const usesSlug = linkPrefix(poolType) !== null

  useEffect(() => {
    if (isOpen && !enabledPoolTypes) {
      getEnabledPoolTypes().then(setEnabledPoolTypes)
    }
  }, [isOpen, enabledPoolTypes])

  // The link follows the name until the commissioner edits it
  useEffect(() => {
    if (usesSlug && !linkEdited) {
      form.setValue('publicSlug', generateSlugFromName(name ?? ''), { shouldValidate: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, usesSlug, linkEdited])

  // A name with no letters or numbers gives no link: open the box so they can type one
  useEffect(() => {
    if (usesSlug && !linkEdited && name?.trim() && !generateSlugFromName(name)) setLinkOpen(true)
  }, [usesSlug, linkEdited, name])

  const checkSlugAvailability = useCallback(async (slug: string, type: PoolType) => {
    const table = SLUG_TABLE[type]
    if (!table || !slug || slug.length < 3) {
      setSlugAvailable(null)
      return
    }
    setCheckingSlug(true)
    const available = await checkSlugAvail(slug, table)
    setSlugAvailable(available)
    setCheckingSlug(false)
  }, [])

  useEffect(() => {
    if (!usesSlug || !publicSlug || slugError) {
      setSlugAvailable(null)
      return
    }
    const timeoutId = setTimeout(() => {
      checkSlugAvailability(publicSlug, poolType)
    }, 500)
    return () => clearTimeout(timeoutId)
  }, [publicSlug, poolType, slugError, checkSlugAvailability, usesSlug])

  const handleSlugChange = (value: string) => {
    setLinkEdited(true)
    form.setValue('publicSlug', formatSlugInput(value), { shouldValidate: true })
  }

  // A squares pool is several inserts. When one after the `pools` row fails, remove what this
  // submit already inserted (games, then the type row, then the `pools` row) and show the
  // original error. If a cleanup delete fails too, say a half-made pool may remain.
  const failSquaresCreate = async (
    supabase: ReturnType<typeof createClient>,
    poolId: string,
    sqPoolId: string | null,
    message: string
  ) => {
    let cleanedUp = true
    if (sqPoolId) {
      const { error: gamesError } = await supabase.from('sq_games').delete().eq('sq_pool_id', sqPoolId)
      if (gamesError) cleanedUp = false
      if (cleanedUp) {
        const { data, error: sqPoolDeleteError } = await supabase
          .from('sq_pools')
          .delete()
          .eq('id', sqPoolId)
          .select('id')
        if (sqPoolDeleteError || !data || data.length === 0) cleanedUp = false
      }
    }
    if (cleanedUp) {
      const { data, error: poolDeleteError } = await supabase
        .from('pools')
        .delete()
        .eq('id', poolId)
        .select('id')
      if (poolDeleteError || !data || data.length === 0) cleanedUp = false
    }
    setError(
      cleanedUp
        ? message
        : `${message} A half-made pool may remain; you can delete it from the organization page.`
    )
  }

  const onSubmit = async (values: CreatePoolValues) => {
    setError(null)

    if (values.poolType === 'bowl_buster' && !values.publicSlug) {
      setLinkOpen(true)
      setError('Add a link for players before creating the pool.')
      return
    }

    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      setError('Sign in again, then try once more.')
      return
    }

    const { data: pool, error: poolError } = await supabase
      .from('pools')
      .insert({
        name: values.name,
        org_id: orgId,
        type: values.poolType,
        // NFL Desperation has no setup phase (schedule comes from ESPN), so it opens on creation;
        // a draft Desperation pool would silently reject every player at the public join link.
        status: values.poolType === 'nfl_desperation' || values.poolType === 'bowl_buster' ? 'open' : 'draft',
        created_by: user.id,
      })
      .select()
      .single()

    if (poolError) {
      setError(poolError.message)
      return
    }

    // For Squares, create sq_pool and games
    if (values.poolType === 'squares') {
      const sqMode = values.squaresEventType === 'single_game' ? 'single_game' : 'full_playoff'

      const { data: sqPool, error: sqPoolError } = await supabase
        .from('sq_pools')
        .insert({
          pool_id: pool.id,
          reverse_scoring: values.reverseScoring,
          mode: sqMode,
          event_type: values.squaresEventType,
          grid_size: values.gridSize,
          ...(values.squaresEventType === 'single_game'
            ? { scoring_mode: scoringModeFor(values.winMoments, values.everyScore), win_moments: values.winMoments }
            : { scoring_mode: null }),
          public_slug: values.publicSlug || null,
        })
        .select()
        .single()

      if (sqPoolError) {
        await failSquaresCreate(supabase, pool.id, null, sqPoolError.message)
        return
      }

      if (sqMode === 'full_playoff') {
        const template = getGamesTemplateForEventType(values.squaresEventType)
        const gamesToInsert = template.map((game) => ({
          sq_pool_id: sqPool.id,
          game_name: game.name,
          home_team: 'TBD',
          away_team: 'TBD',
          round: game.round,
          display_order: game.display_order,
          pays_halftime: game.round === 'super_bowl',
          status: 'scheduled',
        }))

        // A bowl-season pool starts with no games; they are loaded from ESPN later
        if (gamesToInsert.length > 0) {
          const { error: gamesError } = await supabase.from('sq_games').insert(gamesToInsert)
          if (gamesError) {
            await failSquaresCreate(supabase, pool.id, sqPool.id, gamesError.message)
            return
          }
        }
      } else {
        const { error: gameError } = await supabase
          .from('sq_games')
          .insert({
            sq_pool_id: sqPool.id,
            game_name: values.gameName || 'Game',
            home_team: values.homeTeam || 'TBD',
            away_team: values.awayTeam || 'TBD',
            round: 'single_game',
            display_order: 1,
            pays_halftime: values.winMoments.includes('halftime'),
            status: 'scheduled',
          })
        if (gameError) {
          await failSquaresCreate(supabase, pool.id, sqPool.id, gameError.message)
          return
        }
      }
    }

    if (values.poolType === 'golf') {
      const { error: gpPoolError } = await supabase
        .from('gp_pools')
        .insert({ pool_id: pool.id })
      if (gpPoolError) {
        setError(gpPoolError.message)
        return
      }
    }

    if (values.poolType === 'march_madness') {
      const { error: mmPoolError } = await supabase
        .from('mm_pools')
        .insert({
          pool_id: pool.id,
          tournament_year: new Date().getFullYear(),
          public_slug: values.publicSlug || null,
        })
      if (mmPoolError) {
        setError(mmPoolError.message)
        return
      }
    }

    if (values.poolType === 'nfl_desperation') {
      // NFL season year = the calendar year the season kicked off (Jan/Feb belong to the prior season)
      const now = new Date()
      const seasonYear = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear()
      const { error: ndPoolError } = await supabase
        .from('nd_pools')
        .insert({
          pool_id: pool.id,
          season_year: seasonYear,
          public_slug: values.publicSlug || null,
        })
      if (ndPoolError) {
        setError(ndPoolError.message)
        return
      }
    }

    if (values.poolType === 'bowl_buster') {
      const { error: bowlPoolError } = await supabase
        .from('bowl_pools')
        .insert({
          pool_id: pool.id,
          public_slug: values.publicSlug ?? '',
          season_year: bowlSeasonYear(new Date()),
        })
      if (bowlPoolError) {
        setError(bowlPoolError.message)
        return
      }
    }

    handleOpenChange(false)
    router.refresh()
    router.push(`/pools/${pool.id}`)
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      form.reset(DEFAULTS)
      setStep('type')
      setError(null)
      setSlugAvailable(null)
      setCheckingSlug(false)
      setLinkEdited(false)
      setLinkOpen(false)
    }
  }

  const chooseType = (type: PoolType) => {
    form.setValue('poolType', type)
    setError(null)
    setStep('details')
  }

  const cards: PoolTypeCard[] | null = enabledPoolTypes ? poolTypeCards(enabledPoolTypes) : null
  const year = new Date().getFullYear()

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant={variant}>{label}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {step === 'type' ? (
          <>
            <DialogHeader>
              <DialogTitle>What kind of pool?</DialogTitle>
              <DialogDescription>The next screen asks only what that pool needs.</DialogDescription>
            </DialogHeader>
            <TypeStep cards={cards} onChoose={chooseType} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
            </DialogFooter>
          </>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <DialogHeader>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="-ml-0 h-11 self-start px-0 text-sm md:h-8"
                  onClick={() => { setError(null); setStep('type') }}
                >
                  ← Back
                </Button>
                <DialogTitle>{poolTypeName(poolType)}</DialogTitle>
                <DialogDescription>{cards?.find(c => c.type === poolType)?.line}</DialogDescription>
              </DialogHeader>

              <div className="mt-4 space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Pool name</FormLabel>
                      <FormControl>
                        <Input placeholder={namePlaceholder(poolType, squaresEventType, year)} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <PoolLinkField
                  type={poolType}
                  slug={publicSlug}
                  editing={linkOpen}
                  onEdit={() => setLinkOpen(true)}
                  onChange={handleSlugChange}
                  error={slugError}
                  available={slugAvailable}
                  checking={checkingSlug}
                />

                {poolType === 'squares' && <SquaresOptions form={form} />}

                {AFTERWARD[poolType] && (
                  <p className="text-xs text-muted-foreground">{AFTERWARD[poolType]}</p>
                )}

                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
              </div>

              <DialogFooter className="mt-6">
                <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    form.formState.isSubmitting ||
                    (usesSlug && (slugAvailable === false || checkingSlug))
                  }
                >
                  {form.formState.isSubmitting ? 'Creating…' : 'Create pool'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}
