const MAJOR_MINOR = /^v?(\d+)\.(\d+)\.\d+$/

/**
 * The image tag in the compose file follows the patch versions of one minor version. A release with another major or
 * minor number needs a new tag first. Returns null for a patch release or for a version that does not parse.
 */
export function getImageTagSentence(runningVersion: string, newVersion: string): string | null {
  const running = MAJOR_MINOR.exec(runningVersion)
  const newer = MAJOR_MINOR.exec(newVersion)
  if (running === null || newer === null) return null
  if (running[1] === newer[1] && running[2] === newer[2]) return null
  return `Change the image tag in compose.yml to ${newer[1]}.${newer[2]} first.`
}
