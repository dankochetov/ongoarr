type NumberingKind = { kind: string }

/**
 * The numbering that a download request names: the numbering of the preview, or under 'Automatic' the numbering that
 * 'Automatic' found. The result is nothing, or 'Automatic' itself, when the preview found no numbering.
 */
export function getRequestNumbering<Numbering extends NumberingKind>(preview: {
  numbering: Numbering
  automatic: { numbering: Numbering } | null
}): Numbering | undefined {
  return preview.numbering.kind === 'automatic' ? preview.automatic?.numbering : preview.numbering
}

/** True if a video file of the request has a link that comes through the numbering. */
export function isNumberingUsedByFiles(
  videos: readonly { video: { code: string | null; isLinkedThroughNumbering: boolean } }[],
): boolean {
  return videos.some(({ video }) => video.code !== null && video.isLinkedThroughNumbering)
}
