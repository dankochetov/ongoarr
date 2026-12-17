# Settings of Sonarr, Radarr, Jackett and qBittorrent

Ongoarr is the only part of your setup that searches for releases and starts downloads. Sonarr and Radarr stay your
libraries. This guide describes the settings of the other services that make this work. It covers stock versions of
all services and needs no patch.

Each step has one of two labels:

- **Needed.** Ongoarr does not work, or it refuses to replace files, without this setting.
- **Recommended.** Ongoarr works without it, but you can get duplicate downloads or worse results.

## Summary

| Service | Setting | Label |
| --- | --- | --- |
| Sonarr, Radarr | API key, and the address that Ongoarr can reach | Needed |
| Sonarr, Radarr | Root folder and quality profile, when there is more than one | Needed |
| Sonarr, Radarr | Recycle bin path | Needed for automatic replacements |
| Sonarr, Radarr | Recycle bin cleanup of 14 days | Recommended |
| Sonarr, Radarr | No indexers, no import lists, RSS sync interval 0 | Recommended |
| Sonarr, Radarr | No download client | Recommended |
| Sonarr, Radarr, qBittorrent | The same path to the download folder | Needed |
| qBittorrent | Web UI turned on, user name and password | Needed |
| Jackett | API key, and indexers named `rutracker` and `kinozal` | Needed for these trackers |
| Jackett (rutracker) | FlareSolverr, when rutracker shows a challenge | Needed |
| Jackett (rutracker) | Title rewrites off, in particular 'Strip Russian Letters' | Recommended |
| Jackett (kinozal) | Title rewrites off, sort by seeders | Recommended |

## Order

1. Set the [recycle bins](#recycle-bins) before the first start. Ongoarr can replace files at its first round.
2. Start Ongoarr and complete its setup. Check each service with the button 'Test' in 'Settings'.
3. Set up [Jackett](#jackett).
4. Check by hand that a search and one download work.
5. Do the steps of [Sonarr and Radarr](#sonarr-and-radarr) only after step 4 passed.
6. Do the [read-only check](#read-only-check).

## qBittorrent

1. Turn on the Web UI and set a user name and a password. Enter them in Ongoarr.
2. Set the default save path to a folder that Sonarr and Radarr can also reach under the same path. See
   [the shared download path](../README.md#the-shared-download-path).
3. Ongoarr creates the category `ongoarr` when it is missing, with an empty save path, so torrents land in the default
   save path. It adds each new torrent to this category.

Ongoarr works with qBittorrent 4 and 5. It handles the differences of the two versions in the Web UI API.

## Sonarr and Radarr

### Needed

1. Copy the API key from Settings > General and enter it in Ongoarr. The address must be reachable from the Ongoarr
   container.
2. If you have more than one root folder or quality profile, choose one in the setup of Ongoarr. Without a choice, the
   add of a series or a movie fails. With exactly one of each, Ongoarr uses it.
3. Make the download folder visible under the same path as in qBittorrent. Ongoarr tells Sonarr and Radarr the path
   that qBittorrent reports, and they import from that path.

### Recycle bins

In Sonarr and in Radarr, open Settings > Media Management. Set the recycle bin path. Set the recycle bin cleanup to
14 days. Ongoarr does not read the cleanup days. The 14 days are a recommendation.

Ongoarr reads the recycle bin path of both services at the start of each round. If a path is empty, Ongoarr does not
replace files with better versions, and the main page shows a banner. Until the first read succeeds, it does not
replace them either. A replacement that you start by hand is not blocked.

Without a recycle bin path, Sonarr and Radarr delete a replaced file permanently.

### Indexers, import lists and the download client

Ongoarr adds each series with the monitored flag, so Sonarr treats its missing episodes as wanted. It starts no search
in Sonarr or Radarr itself. If Sonarr or Radarr still has indexers, RSS sync or import lists, it grabs releases on its
own. That gives these problems:

1. Two downloads of the same episode, one from Ongoarr and one from Sonarr.
2. Releases that ignore the rules of Ongoarr for audio and subtitles.
3. Files from Sonarr that Ongoarr later wants to replace.

Ongoarr imports through the manual import of Sonarr and Radarr in copy mode. This needs no download client in Sonarr or
Radarr. Do these steps in Sonarr and in Radarr:

1. Write down the current indexers, the import lists, the download client and the RSS sync interval. You need them to
   undo the change.
2. Wait until each running grab of Sonarr or Radarr finishes, or remove the grab from qBittorrent.
3. Remove the indexers and the import lists. Set the RSS sync interval to 0.
4. Remove the download client.
5. Keep file renaming and your quality profiles as they are. Ongoarr does not depend on them.

If you keep a download client in Sonarr or Radarr, give it its own category, for example `tv-sonarr` for Sonarr and
`radarr` for Radarr. Do not use `ongoarr` and do not leave the category empty. A client without a category lists all
torrents of qBittorrent in its queue, and the torrents of Ongoarr would appear there as downloads that it did not
start.

## Jackett

Ongoarr searches rutracker and kinozal through the Torznab API of Jackett. Nyaa needs no Jackett.

1. Set up the indexers `rutracker` and `kinozal` in Jackett. If you name them differently, enter the names in
   'Settings'.
2. Copy the API key from the top of the Jackett page and enter it in Ongoarr.

### FlareSolverr for rutracker

rutracker can answer Jackett with a Cloudflare challenge. Jackett then shows 'Challenge detected but FlareSolverr is
not configured'. Start [FlareSolverr](https://github.com/FlareSolverr/FlareSolverr) beside Jackett, in the same
compose file:

```yaml
services:
  flaresolverr:
    image: ghcr.io/flaresolverr/flaresolverr:latest
    restart: unless-stopped
```

On the Jackett page, set 'FlareSolverr API URL' to `http://flaresolverr:8191` and apply the server settings. Then add
the indexer again. FlareSolverr needs no published port.

### Settings of the rutracker indexer

1. Turn off 'Strip Russian Letters'. In stock Jackett it is on by default. Ongoarr reads Russian words in rutracker
   titles, for example the tag of a hardsub release and the word 'из' in '[1-4 из 12]'.
2. Keep 'Add RUS to end of all titles', 'Move first tags to end of release title' and 'Move all tags to end of release
   title' off. They are off by default.
3. Keep 'Use Magnet Links' off. This is needed. It is the default. Ongoarr downloads the .torrent file through the link
   that Jackett gives, and it refuses a link that is not an http link.

### Settings of the kinozal indexer

1. Turn off 'Strip Cyrillic Letters' and 'Add RUSSIAN to end of all titles'. In stock Jackett both are on by default.
2. Set 'Sort requested from site' to seeders and 'Order requested from site' to desc.

Jackett always rewrites the tags of kinozal titles, for example 'СТ' to 'Sub' and 'ДБ' to 'DUB'. Ongoarr reads the
rewritten form.

### The limit of the rutracker sort

The stock rutracker indexer of Jackett has no setting for the sort order. It sends no sort option to rutracker, and it
reads one page of results. A wide search, for example a short title that many topics contain, can return a page without
the release that has the most seeders. Ongoarr then does not see that release in the list.

You can do one of two things:

1. Make the search narrower. In the release search of the series, add a search title that is more specific, for
   example the full original title or the title with the year. Ongoarr sends the titles that you add first.
2. Paste the topic link. Copy the link of the rutracker topic into the command field at the top of the page. Ongoarr
   previews that topic. It finds the torrent through a Jackett search for the topic id, so a narrow title that the
   topic contains helps here too.

Ongoarr also reads the forum feed of rutracker without Jackett. By default it reads forum 1106. The setting
`RUTRACKER_FORUMS` changes the forums. That path finds new topics of these forums even when a title search misses
them.

The kinozal indexer has the sort setting, so this limit applies to rutracker only.

## Read-only check

This check reads the settings of Sonarr and Radarr through their APIs. It changes nothing. Run it in a bash shell on a
machine that can reach both services. Set `SONARR_URL`, `SONARR_API_KEY`, `RADARR_URL` and `RADARR_API_KEY` in the
shell first. The commands need `curl` and `jq`.

```bash
check() {
  local url=$1 key=$2
  get() { curl -fsS -H "X-Api-Key: $key" "$url/api/v3/$1"; }
  echo "Indexers: $(get indexer | jq length)"
  echo "Import lists: $(get importlist | jq length)"
  echo "Download clients: $(get downloadclient | jq length)"
  echo "RSS sync interval: $(get config/indexer | jq .rssSyncInterval)"
  get config/mediamanagement | jq '{recycleBin, recycleBinCleanupDays}'
}
check "$SONARR_URL" "$SONARR_API_KEY"
check "$RADARR_URL" "$RADARR_API_KEY"
```

The setup is complete when the output for Sonarr and for Radarr shows these values:

1. Indexers: 0.
2. Import lists: 0.
3. Download clients: 0, or a client with its own category.
4. RSS sync interval: 0.
5. `recycleBin` holds a path.
6. `recycleBinCleanupDays` is 14.
