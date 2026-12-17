const titleOrder = new Intl.Collator('en', { sensitivity: 'accent' })

/** The order of two titles by English rules, without regard to upper and lower case. */
export function compareTitles(first: string, second: string): number {
  return titleOrder.compare(first, second)
}

/** Lower case, with one space for every run of characters that are no letters and no digits. The sign × counts as the letter x. */
export function normalizeTitle(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('×', 'x')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
}

/** Drops each title that is missing, has no letter and no digit, or repeats an earlier title in letter case or punctuation. */
export function removeRepeatedTitles(titles: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>()
  return titles.filter((title): title is string => {
    const key = title === undefined ? '' : normalizeTitle(title)
    if (key === '' || seen.has(key)) return false
    seen.add(key)
    return true
  })
}
