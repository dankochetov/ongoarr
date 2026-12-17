/**
 * The rejections of a manual import check that say that the new file is not an upgrade of the library file. The texts
 * follow the import upgrade rule in the source code of Sonarr and Radarr. A manual import check on the server did not
 * confirm them yet.
 */
export const UPGRADE_REJECTIONS = {
  sonarr: [
    'Not an upgrade for existing episode file(s). Existing quality: WEBDL-2160p. New Quality WEBDL-1080p.',
    'Not a quality revision upgrade for existing episode file(s)',
    'Not a Custom Format upgrade for existing episode file(s). New: [] (0) do not improve on Existing: [Russian Subs] (100)',
  ],
  radarr: [
    'Not an upgrade for existing movie file. Existing quality: Bluray-2160p. New Quality WEBDL-1080p.',
    'Not a quality revision upgrade for existing movie file(s)',
    'Not a Custom Format upgrade for existing movie file(s). New: [] (0) do not improve on Existing: [Russian Subs] (100)',
  ],
} as const
