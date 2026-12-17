/**
 * Names a tracker topic by the second-last label of the host name and the topic id, for example 'rutracker:6877836'.
 * The key stays the same when the tracker moves to another domain ending.
 */
export function getTopicKey(link: string | null | undefined): string | null {
  if (!link || !URL.canParse(link)) return null
  const url = new URL(link)
  const labels = url.hostname.split('.')
  // An empty value counts like an absent parameter.
  const topicId = ['t', 'id']
    .map((name) => url.searchParams.getAll(name).find((value) => value !== ''))
    .find((value) => value !== undefined && /^\d+$/.test(value))
  if (labels.length < 2 || topicId === undefined) return null
  return `${labels.at(-2)}:${topicId}`
}
