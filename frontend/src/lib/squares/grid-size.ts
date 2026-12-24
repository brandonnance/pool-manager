/**
 * The size of a squares grid. A 10×10 gives each row and column one digit; a 5×5
 * gives it two. The draw is the same for both: ten shuffled digits each way
 * (`sq_pools.row_numbers`, `col_numbers`), which a 5×5 reads in pairs.
 *
 * The size is always passed, never assumed: nothing here has a default.
 */
export type GridSize = 5 | 10

/** `sq_pools.grid_size` as a size. Anything else is an error, never a 10×10 by default. */
export function toGridSize(value: number): GridSize {
  if (value !== 5 && value !== 10) throw new Error(`Not a squares grid size: ${value}`)
  return value
}

export function squaresOn(size: GridSize): number {
  return size * size
}

/** Which row (or column) a score's last digit is on; -1 when the numbers are not drawn. */
export function digitIndex(numbers: number[], digit: number, size: GridSize): number {
  const position = numbers.indexOf(digit)
  return position === -1 ? -1 : Math.floor(position / (10 / size))
}

/** The digits at the head of a row or column: "7", or in a 5×5 "2 · 7", smaller first. */
export function headerDigits(numbers: number[], index: number, size: GridSize): string {
  const each = 10 / size
  return numbers.slice(index * each, (index + 1) * each).sort((a, b) => a - b).join(' · ')
}
