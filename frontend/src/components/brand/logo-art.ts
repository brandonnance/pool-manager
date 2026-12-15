/**
 * The Drewsbracket logo as shapes: a 2×2 corner of a squares sheet with one square
 * highlighted, the name in heavy condensed capitals, and a marker swipe under it.
 * Redrawn as clean geometry from the approved artwork (docs/brand/drewsbracket-logo-original.png)
 * so it is sharp at any size and takes the site's own colors.
 *
 * The letters are drawn, not typed: renaming the product means redrawing LETTERS as well
 * as changing SITE_NAME (lib/site.ts). app/icon.svg repeats the grid (a static file cannot
 * import); logo-art.test.ts keeps the two the same.
 *
 * Pure data, one coordinate system for every part. Used by the page components
 * (wordmark.tsx) and the link-preview images (lib/og/share-card.tsx).
 */

/** Grid, name and swipe. */
export const LOCKUP_BOX = { x: -588, y: 24, width: 2684, height: 554 } as const
/** The grid alone. */
export const GRID_BOX = { x: -588, y: 24, width: 540, height: 540 } as const

export const viewBoxOf = (b: { x: number; y: number; width: number; height: number }) =>
  `${b.x} ${b.y} ${b.width} ${b.height}`

/** The grid's ink frame; the four squares sit on top of it and leave the ruled lines showing. */
export const GRID_FRAME = { ...GRID_BOX, rx: 62 } as const

/** Three paper squares. */
export const GRID_BLANK =
  'M-547 274V85A20 20 0 0 1 -527 65H-338V274ZM-298 65H-109A20 20 0 0 1 -89 85V274H-298ZM-547 314H-338V523H-527A20 20 0 0 1 -547 503Z'

/** "Your square": the highlighted one. */
export const GRID_YOURS = 'M-298 314H-89V503A20 20 0 0 1 -109 523H-298Z'

/** The name, one path per letter. Counters need `fill-rule: evenodd`. */
export const LETTERS = [
  'M14 32H96A72 76 0 0 1 168 108V376A72 76 0 0 1 96 452H14ZM77 99V386H88A16 16 0 0 0 104 370V115A16 16 0 0 0 88 99Z', // D
  'M191 32H275A74 74 0 0 1 349 106V188C349 230 340 255 318 269L355 452H292L256 284V452H191ZM256 99V220H268A16 16 0 0 0 284 204V115A16 16 0 0 0 268 99Z', // R
  'M372 32H495V98H437V199H488V268H437V382H495V452H372Z', // E
  'M506 32H568L591 280L614 32H666L688 268L713 32H770L723 452H657L637 264L614 452H548Z', // W
  'M927 167H868V106A13 14 0 0 0 842 106V152C842 168 847 177 857 189L903 243C920 263 927 280 927 306V384A76 75 0 0 1 775 384V306H836V375A13 14 0 0 0 862 375V320C862 306 858 298 849 287L801 228C785 208 778 190 778 162V101A74.5 75 0 0 1 927 101Z', // S
  'M945 32H1021A74 74 0 0 1 1095 106V156C1095 194 1085 216 1063 228C1085 239 1095 262 1095 298V378A74 74 0 0 1 1021 452H945ZM1007 98V200H1018A15 15 0 0 0 1033 185V113A15 15 0 0 0 1018 98ZM1007 263V383H1018A15 15 0 0 0 1033 368V278A15 15 0 0 0 1018 263Z', // B
  'M1114 32H1194A74 74 0 0 1 1268 106V188C1268 230 1259 255 1238 269L1272 452H1210L1177 284V452H1114ZM1177 98V220H1189A16 16 0 0 0 1205 204V114A16 16 0 0 0 1189 98Z', // R
  'M1332 32H1410L1464 452H1400L1389 366H1348L1337 452H1279ZM1370 150L1355 301H1385Z', // A
  'M1615 180H1556V106A13.5 14 0 0 0 1529 106V375A13.5 14 0 0 0 1556 375V297H1615V385A73 74 0 0 1 1469 385V100A73 74 0 0 1 1615 100Z', // C
  'M1633 32H1695V190L1735 32H1800L1746 230L1804 452H1740L1697 297V452H1633Z', // K
  'M1815 32H1943V97H1880V199H1934V267H1880V381H1945V452H1815Z', // E
  'M1955 32H2096V96H2059V452H1992V96H1955Z', // T
].join('')

/** The marker swipe under the name, dry at the right end. */
export const SWIPE =
  'M56 503C190 497 320 493 480 493C900 489 1500 489 1850 493C1890 492 1925 493 1958 498L1932 501C1965 504 2000 503 2030 502C2048 501 2058 506 2061 518C2066 536 2062 552 2052 562C2044 569 2030 568 2008 566C1980 564 1958 560 1936 557C1880 554 1826 545 1768 547L1802 553L1770 567C1500 561 1100 560 700 561C450 562 240 570 62 577C48 578 39 572 32 561C22 545 21 531 31 515C37 506 45 503 56 503Z'

export interface LogoColors {
  ink: string
  paper: string
  yellow: string
  green: string
}

/** The logo as an image source, for renderers that take an `<img>` rather than inline shapes. */
export function logoDataUri(part: 'lockup' | 'grid', c: LogoColors): string {
  const f = GRID_FRAME
  const grid =
    `<rect x="${f.x}" y="${f.y}" width="${f.width}" height="${f.height}" rx="${f.rx}" fill="${c.ink}"/>` +
    `<path d="${GRID_BLANK}" fill="${c.paper}"/><path d="${GRID_YOURS}" fill="${c.yellow}"/>`
  const name = `<path d="${LETTERS}" fill="${c.ink}" fill-rule="evenodd"/><path d="${SWIPE}" fill="${c.green}"/>`
  const box = part === 'lockup' ? LOCKUP_BOX : GRID_BOX
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBoxOf(box)}" width="${box.width}" height="${box.height}">` +
    `${grid}${part === 'lockup' ? name : ''}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
