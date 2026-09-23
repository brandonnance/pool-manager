/**
 * Link-preview image (og:image) for texts and group chats: a sheet torn off
 * the pad, in the same world as the app (DESIGN.md). One card, a few motifs.
 *
 * Rendered by next/og (Satori): flexbox only, inline styles, TTF fonts.
 */
import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BRAND_NAME } from '@/components/brand/wordmark'

export const OG_SIZE = { width: 1200, height: 630 }
export const OG_CONTENT_TYPE = 'image/png'

// DESIGN.md tokens (Satori can't read CSS variables).
const C = {
  ink: '#1a1f1c',
  inkMuted: '#56605a',
  desk: '#edf0ea',
  paper: '#ffffff',
  paperShade: '#f4f6f1',
  rule: '#cdd6c8',
  ruleStrong: '#9fb09a',
  ledger: '#1f5c3d',
  ledgerTint: '#e3eee5',
  stamp: '#c1352b',
  hlYellow: '#fff04a',
  hlGreen: '#b9f18a',
  hlPink: '#ffb3d1',
}

const DISPLAY = 'League Gothic'
const TEXT = 'Libre Franklin'

let fontsPromise: ReturnType<typeof loadFonts> | null = null

async function loadFonts() {
  const dir = join(process.cwd(), 'assets/og')
  const [gothic, regular, semibold, bold] = await Promise.all([
    readFile(join(dir, 'LeagueGothic-Regular.ttf')),
    readFile(join(dir, 'LibreFranklin-Regular.ttf')),
    readFile(join(dir, 'LibreFranklin-SemiBold.ttf')),
    readFile(join(dir, 'LibreFranklin-Bold.ttf')),
  ])
  return [
    { name: DISPLAY, data: gothic, weight: 400 as const, style: 'normal' as const },
    { name: TEXT, data: regular, weight: 400 as const, style: 'normal' as const },
    { name: TEXT, data: semibold, weight: 600 as const, style: 'normal' as const },
    { name: TEXT, data: bold, weight: 700 as const, style: 'normal' as const },
  ]
}

export type ShareMotif = 'grid' | 'ladder' | 'bracket' | 'mark'

export interface ShareCardProps {
  /** Small line above the rule: the pool type, "NFL Desperation · 2026 season" */
  kicker: string
  /** The big line: almost always the pool's name */
  title: string
  /** Optional lead-in above the title, on a highlighter swipe ("You're invited to") */
  lead?: string
  subtitle?: string
  /** Red rubber stamp: FINAL, NUMBERS LOCKED. One per card. */
  stamp?: string
  /** Quieter green tag for open states: OPEN TO JOIN */
  tag?: string
  /** Plain status line next to the stamp/tag: "Week 3 · picks lock Sun 12:00 PM CT" */
  detail?: string
  motif?: ShareMotif
}

/** The fallback card: homepage, sign-in, and any link that doesn't resolve to a pool. */
export const BRAND_CARD: ShareCardProps = {
  kicker: 'Office pools',
  title: 'The break-room sheet, done right',
  subtitle: "Squares, pick'em and bracket pools for your group.",
  motif: 'grid',
}

function titleSize(title: string): number {
  const n = title.length
  if (n <= 14) return 150
  if (n <= 24) return 116
  if (n <= 36) return 96
  return 80
}

function GridMark({ size }: { size: number }) {
  const line = Math.max(2, Math.round(size / 13))
  // Children are positioned inside the border, so work in the inner box.
  const inner = size - line * 2
  const mid = inner / 2
  const quad = inner - (mid + line / 2)
  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width: size,
        height: size,
        border: `${line}px solid ${C.ink}`,
        borderRadius: Math.round(size / 13),
        background: C.paper,
      }}
    >
      <div style={{ position: 'absolute', left: mid + line / 2, top: mid + line / 2, width: quad, height: quad, background: C.hlYellow }} />
      <div style={{ position: 'absolute', left: mid - line / 2, top: 0, width: line, height: inner, background: C.ink }} />
      <div style={{ position: 'absolute', top: mid - line / 2, left: 0, height: line, width: inner, background: C.ink }} />
    </div>
  )
}

function Stamp({ children }: { children: string }) {
  return (
    <div style={{ display: 'flex', transform: 'rotate(-4deg)', border: `4px solid ${C.stamp}`, borderRadius: 3, padding: 4 }}>
      <div
        style={{
          display: 'flex',
          border: `2px solid ${C.stamp}`,
          padding: '6px 16px 2px',
          fontFamily: DISPLAY,
          fontSize: 50,
          lineHeight: 1,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: C.stamp,
        }}
      >
        {children}
      </div>
    </div>
  )
}

function Tag({ children }: { children: string }) {
  return (
    <div
      style={{
        display: 'flex',
        border: `2px solid ${C.ledger}`,
        background: C.ledgerTint,
        color: C.ledger,
        borderRadius: 4,
        padding: '8px 16px',
        fontFamily: TEXT,
        fontWeight: 700,
        fontSize: 24,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
      }}
    >
      {children}
    </div>
  )
}

/** A corner of the squares sheet: numbered axes, a few squares already marked. */
function GridMotif() {
  const cell = 25
  const gap = 2
  const marks: Record<string, string> = {
    '1-6': C.hlGreen,
    '3-2': C.hlPink,
    '4-8': C.hlGreen,
    '6-4': C.hlYellow,
    '8-1': C.hlPink,
  }
  const ring = { row: 6, col: 4 }
  const digits = [7, 2, 9, 0, 4, 1, 8, 5, 3, 6]
  const axis = { width: cell, height: cell, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: DISPLAY, fontSize: 22, color: C.ink } as const
  return (
    <div style={{ display: 'flex', flexDirection: 'column', transform: 'rotate(2deg)' }}>
      <div style={{ display: 'flex', gap, marginLeft: cell + gap }}>
        {digits.map((d) => <div key={d} style={axis}>{String(d)}</div>)}
      </div>
      <div style={{ display: 'flex', gap }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap }}>
          {[...digits].reverse().map((d) => <div key={d} style={axis}>{String(d)}</div>)}
        </div>
        <div style={{ display: 'flex', position: 'relative', flexDirection: 'column', gap, background: C.ruleStrong, border: `${gap}px solid ${C.ruleStrong}` }}>
          {Array.from({ length: 10 }, (_, r) => (
            <div key={r} style={{ display: 'flex', gap }}>
              {Array.from({ length: 10 }, (_, c) => (
                <div key={c} style={{ display: 'flex', width: cell, height: cell, background: marks[`${r}-${c}`] ?? C.paper }} />
              ))}
            </div>
          ))}
          {/* the final-score winner, circled in marker */}
          <div
            style={{
              position: 'absolute',
              left: ring.col * (cell + gap) - 9,
              top: ring.row * (cell + gap) - 7,
              width: cell + 18,
              height: cell + 14,
              border: `3px solid ${C.stamp}`,
              borderRadius: '50%',
              transform: 'rotate(-12deg)',
            }}
          />
        </div>
      </div>
    </div>
  )
}

/** The Desperation scoring ladder: the rule that makes the pool, as numbers. */
function LadderMotif() {
  const rows: Array<[string, string]> = [['3 for 3', '6'], ['5 for 5', '15'], ['10 for 10', '55']]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 290 }}>
      <div style={{ display: 'flex', fontFamily: TEXT, fontWeight: 600, fontSize: 20, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMuted, paddingBottom: 10, borderBottom: `3px solid ${C.ink}` }}>
        Every pick has to win
      </div>
      {rows.map(([label, pts], i) => (
        <div key={label} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '10px 0 6px', borderBottom: `1px solid ${C.rule}` }}>
          <div style={{ display: 'flex', fontFamily: TEXT, fontWeight: 600, fontSize: 28, color: C.ink }}>{label}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: 66, lineHeight: 1, color: C.ink, background: i === 2 ? C.hlYellow : 'transparent', padding: '0 6px' }}>{pts}</div>
            <div style={{ display: 'flex', fontFamily: TEXT, fontSize: 20, color: C.inkMuted }}>pts</div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Eight lines down to one: a bracket being filled in. */
function BracketMotif() {
  const line = `3px solid ${C.ink}`
  const pair = (h: number, w: number) => (
    <div style={{ display: 'flex', width: w, height: h, borderTop: line, borderRight: line, borderBottom: line }} />
  )
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 38 }}>
        {pair(48, 90)}{pair(48, 90)}{pair(48, 90)}{pair(48, 90)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 86 }}>
        {pair(86, 70)}{pair(86, 70)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>{pair(172, 60)}</div>
      <div style={{ display: 'flex', width: 50, height: 34, background: C.hlGreen, borderTop: line, borderBottom: line, borderRight: line }} />
    </div>
  )
}

function Motif({ motif }: { motif: ShareMotif }) {
  if (motif === 'ladder') return <LadderMotif />
  if (motif === 'bracket') return <BracketMotif />
  if (motif === 'mark') return <div style={{ display: 'flex', transform: 'rotate(-3deg)' }}><GridMark size={220} /></div>
  return <GridMotif />
}

function ShareCard({ kicker, title, lead, subtitle, stamp, tag, detail, motif = 'grid' }: ShareCardProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: C.desk, fontFamily: TEXT, color: C.ink }}>
      {/* pad binding */}
      <div style={{ display: 'flex', height: 16, background: C.ledger, borderBottom: '2px solid rgba(0,0,0,0.18)' }} />
      <div style={{ display: 'flex', flex: 1, padding: '36px 52px 0' }}>
        {/* the sheet, running off the bottom edge */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            background: C.paper,
            border: `1px solid ${C.rule}`,
            borderBottomWidth: 0,
            borderRadius: '6px 6px 0 0',
            boxShadow: '0 3px 12px rgba(26,31,28,0.10)',
            padding: '38px 56px 0',
          }}
        >
          {/* masthead */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 16 }}>
            <div style={{ display: 'flex', fontWeight: 600, fontSize: 25, letterSpacing: '0.09em', textTransform: 'uppercase', color: C.ledger }}>
              {kicker}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <GridMark size={36} />
              <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: 44, lineHeight: 1, letterSpacing: '0.04em', textTransform: 'uppercase', paddingTop: 4 }}>
                {BRAND_NAME}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', height: 5, background: C.ink }} />
          <div style={{ display: 'flex', height: 2, marginTop: 4, background: C.ink }} />

          {/* body */}
          <div style={{ display: 'flex', flex: 1, alignItems: 'center', gap: 48, paddingTop: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, paddingBottom: 30 }}>
              {lead && (
                <div style={{ display: 'flex', marginBottom: 14 }}>
                  <div style={{ display: 'flex', fontWeight: 700, fontSize: 36, background: C.hlYellow, padding: '2px 12px', transform: 'rotate(-1deg)' }}>
                    {lead}
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: titleSize(title), lineHeight: 0.95, letterSpacing: '0.01em' }}>
                {title}
              </div>
              {subtitle && (
                <div style={{ display: 'flex', marginTop: 16, fontSize: 31, lineHeight: 1.3, color: C.inkMuted, textWrap: 'balance' }}>
                  {subtitle}
                </div>
              )}
              {(stamp || tag || detail) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 22, rowGap: 16, marginTop: 26 }}>
                  {stamp ? <Stamp>{stamp}</Stamp> : tag ? <Tag>{tag}</Tag> : null}
                  {detail && <div style={{ display: 'flex', fontWeight: 600, fontSize: 28 }}>{detail}</div>}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', paddingBottom: 30 }}>
              <Motif motif={motif} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Previews change as a pool moves (open → locked → final), so let shared
 * caches hold them for minutes, not the year next/og defaults to.
 */
const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=86400' }

export async function renderShareCard(props: ShareCardProps): Promise<ImageResponse> {
  // Cache the fonts per server instance; a failed read retries next time.
  fontsPromise ??= loadFonts().catch((err) => {
    fontsPromise = null
    throw err
  })
  const fonts = await fontsPromise
  return new ImageResponse(<ShareCard {...props} />, { ...OG_SIZE, fonts, headers: CACHE_HEADERS })
}
