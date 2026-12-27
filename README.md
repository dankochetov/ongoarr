<p align="center"><img src="src/web/public/icon.svg" alt="" width="96" height="96"></p>

# Ongoarr

Ongoarr follows your series and movies, finds releases with the original audio and Russian subtitles on rutracker,
kinozal and nyaa, and maps the files of a torrent to episodes. It downloads with qBittorrent and imports the files into
Sonarr and Radarr, which stay your libraries.

It is for people who run Sonarr, Radarr, Jackett and qBittorrent with Docker and who get releases from rutracker,
kinozal or nyaa. On the first two trackers a topic keeps its id, and the torrent in it is replaced when new episodes
come out. Ongoarr follows the topic and downloads only the files of the missing episodes.

![The page 'On air' in the dark theme](docs/screenshots/on-air-dark.png)

![The mapper, which links the files of a torrent to episodes](docs/screenshots/mapper-dark.png)

![The page 'On air' in the light theme](docs/screenshots/on-air-light.png)

The titles and the posters in the screenshots are invented.

## Status

This is a personal project. It comes with no promise of support, and I answer issues when I have time. Versions 0.x
can have breaking changes. Read the release notes before you update. The database of the previous version still opens
after an update.

## Requirements

1. Docker 25 or newer with Docker Compose 2.24 or newer. The image exists for amd64 and arm64.
2. Sonarr 4 and, for movies, Radarr 5 or newer. Ongoarr uses the v3 API that these versions have. It was tested with
   Sonarr 4.0.20 and Radarr 7.0.3.
3. Jackett, in the stock version, with the indexers rutracker and kinozal. rutracker can also need
   [FlareSolverr](docs/services.md#flaresolverr-for-rutracker). Nyaa needs no Jackett.
4. qBittorrent 4 or 5, with the Web UI turned on.
5. Optional: Jellyfin 10, to protect watched episodes from replacements, and a Telegram bot for messages.

The guide [docs/services.md](docs/services.md) lists the settings of these services that Ongoarr needs.

## Installation

Download the compose file and start the service. It needs no `.env` file.

```bash
mkdir ongoarr && cd ongoarr
curl -fsSLO https://raw.githubusercontent.com/dankochetov/ongoarr/main/compose.yml
docker compose up -d
docker compose ps
```

The column STATUS of `docker compose ps` shows `healthy` after a few seconds. Then open
`http://localhost:8080`, or the address of the computer that runs Docker.

At the first start the page opens a setup. It asks for the address and the key of Sonarr, qBittorrent and Jackett.
Radarr, Jellyfin and Telegram are optional steps. Each step has a test, and 'Settings' in the gear menu changes every
value later.

Ongoarr must reach the other services by the addresses that you enter. Inside the compose project of Ongoarr, a name
such as `sonarr` does not resolve. Use the address of the computer and the published port, for example
`http://192.168.1.10:8989`, or put the containers in one Docker network.

To use another port, create a file `.env` next to `compose.yml` with the line `PORT=9090`, and run
`docker compose up -d` again.

## Use Ongoarr as an app on a phone

Ongoarr can run as an app on the home screen of a phone, without the bars of the browser. 'Settings' (the gear in the top bar) has
the button 'Install as app' with the steps for your device.

- **iPhone and iPad:** open the page in Safari. Tap the Share button in the bar of Safari, tap 'Add to Home Screen', then
  tap 'Add'.
- **Android:** open the page in Chrome. Tap 'Install' in the modal, or open the menu of the browser (three dots) and tap
  'Install app' or 'Add to Home screen'.

Chrome on Android installs the app only from an HTTPS address. Over HTTP it adds only a shortcut. Other browsers on an
iPhone or an iPad cannot install the app, so open the page in Safari there.

The app loads its files from the server every time. Without a connection it shows a page that says Ongoarr is not reachable,
with the button 'Try again'. After you update the server, an open page reloads by itself.

## The shared download path

qBittorrent, Sonarr and Radarr must see the download folder under the same path. Ongoarr takes the path from
qBittorrent and gives it to Sonarr and Radarr for the import. If the path differs, the import fails. Ongoarr has no
setting that translates paths.

Ongoarr itself needs no access to the files. It never reads a video file, and it has no volume for the downloads or the
media. Only the database is on its disk.

An example with the folder `/srv/downloads` on the host:

```yaml
services:
  qbittorrent:
    volumes:
      - /srv/downloads:/downloads
  sonarr:
    volumes:
      - /srv/downloads:/downloads
      - /srv/media/tv:/tv
  radarr:
    volumes:
      - /srv/downloads:/downloads
      - /srv/media/movies:/movies
```

In qBittorrent, set the default save path to `/downloads`. Ongoarr imports in copy mode. If the download folder and the
media folder are on one file system, Sonarr and Radarr can use a hardlink instead of a copy.

## Safety

1. The page has no login. Anyone who reaches the port can control Ongoarr and your downloads. Keep it in a private
   network, or put a proxy with a login in front of it. The compose file publishes the port on all interfaces. Behind a
   proxy on the same computer, change the line to `"127.0.0.1:8080:8080"`.
2. `ALLOWED_HOSTS` limits the host names that the page answers to. It stops a malicious website from using your
   browser to reach the service through a name that points to your network. It is empty by default, and then every
   host is accepted. To set it, put a line in `.env` next to `compose.yml` and run `docker compose up -d`:

   ```
   ALLOWED_HOSTS=ongoarr.example.com,192.168.1.20
   ```

   Write host names or IP addresses without a scheme, a port or a wildcard. Letter case and the port do not matter.
   The service answers any other host with the status 403 and a text that names the host. Add every name that you use
   to open the page, also `localhost`, because the service refuses it when it is not in the list.
3. A reverse proxy must pass the original Host header. The check reads only this header. A proxy that replaces it with
   the address of the container gets the status 403 when `ALLOWED_HOSTS` is set.
4. The keys and the passwords are stored as plain text in the database file, and so are the download links of the
   sources, which can hold the Jackett key. Protect the file and every backup of it.

The address `/health` has no secret and ignores `ALLOWED_HOSTS`. Docker uses it for the health check.

## Backup, restore and update

The database is one SQLite file, `/data/ongoarr.db`, in the named volume `data`. SQLite uses its default journal mode,
and the service does not use WAL. A copy of the file is only safe while the service is stopped.

Make a backup next to `compose.yml`:

```bash
docker compose stop ongoarr
docker compose cp ongoarr:/data/ongoarr.db ./ongoarr-backup.db
docker compose start ongoarr
```

To restore a backup, use the command below. The container runs as the user `nobody`, so the restored file must belong to this user. A file that
you copy in with `docker compose cp` belongs to another user, and the service then fails with the error 'attempt to
write a readonly database'. It runs one time as root in a temporary container of the same image,
because only root can change the owner:

```bash
docker compose stop ongoarr
docker compose run --rm --no-deps --user root -v "$PWD":/backup:ro --entrypoint sh ongoarr \
  -c 'cp /backup/ongoarr-backup.db /data/ongoarr.db && rm -f /data/ongoarr.db-journal && chown nobody:nobody /data/ongoarr.db'
docker compose start ongoarr
```

Make a backup before each update. A newer version can change the database in a way that an older version does not understand.

```bash
docker compose pull
docker compose up -d
```

If an update fails, stop the service, set the old image tag in `compose.yml`, restore the backup and start the
service again.

The line `image: ghcr.io/dankochetov/ongoarr:0.1` follows the versions 0.1.x. Each new patch version arrives with
`docker compose pull`. Use `ghcr.io/dankochetov/ongoarr:0.1.0` to stay on exactly one version. A new minor version,
such as 0.2, needs a change of the tag by hand. The tag `latest` follows every release.

### Update notice

Once a day Ongoarr asks GitHub for the latest release. When a newer version exists, the main page shows a banner with a
link to the release notes, and 'Settings' shows the same notice with the update command. Ongoarr does not update
itself. It has no access to Docker, so you run the update command yourself.

The image tag `0.1` follows the patch versions only. When the newer release has another major or minor number, for
example 0.2, change the image tag in `compose.yml` to that number first. 'Settings' then shows this step before the
command. A patch release needs no change of the tag.

For automatic updates of the container, you can run Watchtower or a similar tool next to Ongoarr.
It pulls the new image and restarts the container. It needs access to the Docker socket, which gives it full control of
the Docker host. Make backups on your own schedule, because an automatic
update does not wait for a backup.

## Outside services

Ongoarr sends requests to these services. The page in your browser loads nothing from another host: the fonts are part
of the page, and the posters come through Ongoarr from Sonarr and Radarr.

1. Jackett, on your network: searches rutracker and kinozal and gives the torrent files of their topics.
2. Sonarr, Radarr, qBittorrent and Jellyfin, on your network: library, downloads and watch states.
3. `feed.rutracker.cc` and `api.rutracker.cc`: the public forum feed and the hash list of rutracker. They show new
   topics and changed torrents without a login.
4. `feed.animetosho.net`: the list of nyaa releases of an anime by its AniDB id, and the subtitle tracks of each release.
5. `nyaa.si`: the title search of nyaa, and the .torrent files of its releases.
6. `shikimori.io`: the Russian title of an anime, which Ongoarr adds to the search titles.
7. `raw.githubusercontent.com`: the anime id lists of Fribb and Anime-Lists, one time each day. They map an anime season
   to its AniDB, MAL and TVDB ids.
8. `api.github.com`: one request each day for the latest release of Ongoarr. The request carries no version and no data
   about your installation, and the answer only shows a hint that a newer version exists. The switch `CHECK_FOR_UPDATES`
   ('Check for updates' in 'Settings') turns it off. A saved value of `false` stops the requests at once.
9. `api.telegram.org`: messages, only when you turn on Telegram.
10. The host of a link that you paste: Ongoarr downloads a .torrent link that has no topic directly. A magnet link
   goes to qBittorrent, which contacts the swarm.

The requests to services 3 to 8 come from the computer that runs Ongoarr, so these hosts see its address. They carry
the User-Agent `ongoarr`. The code has no other outside request and sends no usage data.

## Limits

1. Ongoarr uses only rutracker, kinozal and nyaa. Other trackers and other Jackett indexers are not used.
2. Prowlarr is not supported.
3. Stock Jackett cannot sort the results of rutracker by seeders, so a wide search can miss a release. The guide
   describes [what you can do](docs/services.md#the-limit-of-the-rutracker-sort).
4. Sonarr 5 is not supported. Sonarr 4 is the target.
5. Only qBittorrent downloads. Only Jellyfin gives watch states.
6. The rules for audio and subtitles are fixed: original audio, then Russian subtitles, then English.
7. There is no translation of paths between the services.
8. It runs with Docker only. There is no installation without Docker.
9. There is no login, no user account and no encryption of the keys.
10. The page and the messages are in English.

## More documents

1. [docs/services.md](docs/services.md): settings of Sonarr, Radarr, Jackett and qBittorrent.
2. [docs/rules.md](docs/rules.md): how Ongoarr judges releases, follows series, maps files and replaces files.
3. [docs/development.md](docs/development.md): how to build, test and release it.
4. [CONTEXT.md](CONTEXT.md): the terms that the code and the page use.
5. [docs/adr](docs/adr): the decisions behind the design.

## Development

Use Bun 1.4.3 and Node.js 24.19.0. Run `bun install`, then `bun run dev`. The details are in
[docs/development.md](docs/development.md).

## License

Ongoarr is free software under the GNU Affero General Public License, version 3 only. See [LICENSE](LICENSE). The
licenses of the software, fonts and data that it contains are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
