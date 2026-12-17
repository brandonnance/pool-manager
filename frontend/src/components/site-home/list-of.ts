/** "you", "you and Drew", "you, Drew and Pat". */
export function listOf(names: string[]): string {
  if (names.length === 0) return 'nobody yet'
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
