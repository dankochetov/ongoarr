/** The folder of a path with its last slash, or an empty text for a file without a folder. */
export function getFolder(path: string): string {
  return path.slice(0, path.lastIndexOf('/') + 1)
}

export function getLastPathPart(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

type VersionedFile = {
  path: string
  /** The number of the version suffix of the name, or nothing for a name without one. */
  version: number | null
  /** A text that two files share exactly when they have the same link, or nothing for a file without a link. */
  linkKey: string | null
}

/**
 * The first version of a file with a version suffix: a file without a suffix that has the same link.
 * The first version of the same folder wins, and after that the first one in the list.
 * A file without a suffix or without a link has no first version.
 */
export function findFirstVersion<File extends VersionedFile>(file: File, files: readonly File[]): File | undefined {
  if (file.version === null || file.linkKey === null) return undefined
  const firstVersions = files.filter((other) => other.version === null && other.linkKey === file.linkKey)
  return firstVersions.find((other) => getFolder(other.path) === getFolder(file.path)) ?? firstVersions[0]
}
