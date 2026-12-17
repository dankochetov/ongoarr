# Development

This document describes how to run, test and release Ongoarr.

## Tools

Use Bun 1.4.3, the version of the image, and Node.js 24.19.0. Vite, Storybook and the story tests run on Node.js.
Install the packages with `bun install`.

## Run it

The server needs the same environment variables as in production. Bun reads them from a `.env` file in the project
root. Some defaults fit only the container. `DB_PATH` defaults to `/data/ongoarr.db`, and the server ends at start
when it cannot open that file. On a development machine, set it to a writable file, for example `DB_PATH=./dev.db`. Git
ignores files that end in `.db`. `SONARR_URL`, `RADARR_URL`, `QBIT_URL` and `JACKETT_URL` default to Docker host names,
so set them to addresses that the development machine can reach. The file `.env.example` lists every variable.

1. `bun run dev` starts the server on port 8080, or on the port in `PORT`, and the Vite development server on port
   5173. Vite sends every request under `/api` to the server. Open `http://localhost:5173`.
2. `bun run dev:server` starts only the server. It restarts when a source file changes.
3. `bun run dev:web` starts only the Vite development server.
4. `bun run build` builds the page into the directory `dist`.
5. `bun run start` starts the server like in production. It serves the API and the built page.
6. `bun run torrent <path>` prints the info hash and the file list of the .torrent file at `<path>`.

## Tests

1. `bun run typecheck` checks the types of the server, the shared part, and the page with its stories.
2. `bun test` runs the tests of the server, of the shared part and of the page logic. They need no running service,
   and no test calls Sonarr, Radarr, qBittorrent, Jackett, a tracker or an index. The main seam is the HTTP interface:
   a test sends a request to the application and reads the answer.

## Stories

The components of the page have stories in Storybook. Every story also runs as a test in headless Chromium.

1. `bun run storybook` starts Storybook on port 6006.
2. `bun run build-storybook` builds Storybook into the directory `storybook-static`.
3. `bun run test:stories:setup` downloads the headless Chromium shell that the story tests need. Run it one time on
   each development machine. The download has about 200 MB.
4. `bun run test:stories` runs every story as a test. It needs no running Storybook and no running service.

The stories use invented titles and one invented poster. The screenshots in `docs/screenshots` come from stories that
show a whole page. Build Storybook, serve `storybook-static`, and open
`iframe.html?id=<story id>&viewMode=story&globals=theme:dark` in a browser with a width of 1440 px and a device scale of
2. The story ids are in `storybook-static/index.json`.

## The image

The Dockerfile builds the page and then starts the server as the user `nobody`. The script `scripts/check-image.sh`
checks an image. It starts the image without an `.env` file, waits until Docker reports it healthy, and checks that the
page is served and that the service names the three missing settings.

```bash
docker build --tag ongoarr:check .
scripts/check-image.sh ongoarr:check
```

## Check on each push

The workflow `.github/workflows/check.yml` runs on each push to a branch and on each pull request. It runs the type
check, the server tests, the story tests, builds the image and runs `scripts/check-image.sh` on it.

## Release

The version has one source: `version` in `package.json`. The page shows it in 'Settings', with a link to the source of
that version.

1. Change `version` in `package.json` and merge the change into `main`.
2. Push a tag with the letter `v` and the same version, for example `v0.1.0`.
3. The workflow `.github/workflows/release.yml` compares the tag with the version, runs the checks again and builds the
   image for amd64 and arm64. It pushes the image to `ghcr.io` with the full version (`0.1.0`), the minor version
   (`0.1`) and `latest`. A version with a hyphen, such as `0.2.0-rc.1`, gets the full tag only. Then it creates the
   release with generated notes. A version with a hyphen becomes a pre-release.

If the tag and the version differ, the workflow stops with a message. Delete the tag, correct one of the two and push
again.
