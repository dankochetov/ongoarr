export function formatCheckInterval(minutes: number): string {
  if (minutes === 60) return 'every hour'
  return minutes % 60 === 0 ? `every ${minutes / 60} hours` : `every ${minutes} min`
}
