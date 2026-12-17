/**
 * The label of each source of one followed series, by the id of the source. The label is the site name.
 * Two sources of the same site carry their ranks, for example 'rutracker #2'.
 */
export function getLabels(
  sourcesOfSeries: readonly { id: number; siteName: string; rank: number }[],
): Map<number, string> {
  const siteNames = sourcesOfSeries.map((source) => source.siteName)
  return new Map(
    sourcesOfSeries.map(({ id, siteName, rank }) => {
      const isSiteShared = siteNames.indexOf(siteName) !== siteNames.lastIndexOf(siteName)
      return [id, isSiteShared ? `${siteName} #${rank}` : siteName]
    }),
  )
}
