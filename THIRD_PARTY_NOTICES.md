# Third-party notices

Ongoarr is licensed under the GNU Affero General Public License, version 3 only (see `LICENSE`).
This file names the software, fonts, data and ported texts that Ongoarr contains or ships.

## Software

Software in the Docker image and in the built web page:

1. react, react-dom and scheduler 19.3.0 / 0.28.0 (web page). MIT. Copyright (c) Meta Platforms, Inc. and affiliates.
2. hono 4.13.13 and @hono/bun 1.0.1 (server, and the client in the web page). MIT. Copyright (c) 2021 - present, Yusuke Wada and Hono contributors.
3. @hono/zod-validator 0.9.1 (server). MIT. Copyright (c) 2022 - present, Yusuke Wada and Hono contributors.
4. zod 4.6.7 (server). MIT. Copyright (c) 2025 Colin McDonnell.
5. @viren070/parse-torrent-title 0.9.2 (server). MIT. Copyright (c) 2025 Viren070.
6. drizzle-orm 0.45.4 (server). Apache-2.0. The license text is in `licenses/Apache-2.0.txt`. The package has no NOTICE file.
7. @takumi-rs/core 2.23.2 and its binary packages (server, draws the cards of the Telegram messages). MIT OR Apache-2.0. Ongoarr uses it under the Apache-2.0 text in `licenses/Apache-2.0.txt`. The binary contains the font Geist, which is under the SIL Open Font License 1.1 (see the section Fonts).
8. The Bun runtime and Alpine Linux, in the base image `oven/bun:1.4.3-alpine`. They keep their own licenses inside the image.

The packages of items 2 to 7 have their license files in `node_modules` of the image, except @hono/zod-validator, drizzle-orm and @takumi-rs/core. The web page bundle has no license files, so the MIT license text for items 1 to 5 is below.

### MIT license text

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Fonts

The web page serves these fonts from the packages `@fontsource/*`. The server reads the files of Onest from the same package to draw the cards of the Telegram messages. The license is the SIL Open Font License 1.1. The license texts are in the page under `/licenses/`, and the package `@fontsource/onest` holds its own in the image.

1. JetBrains Mono. Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono).
2. Onest. Copyright 2021 The Onest Project Authors (https://github.com/simpals/onest).
3. Unbounded. Copyright 2022 The Unbounded Project Authors (https://github.com/googlefonts/unbounded).
4. Geist, inside the binary of @takumi-rs/core. Copyright (c) 2023 Vercel, in collaboration with basement.studio. The license text is in `licenses/OFL-1.1.txt`.

## Data and ported texts

1. Rejection messages of Sonarr and Radarr (GPL-3.0). `src/server/import-rejections.fixture.ts` holds three short message texts of each program, which the service reads in the answer of a manual import. GPL-3.0 section 13 and AGPL-3.0 section 13 allow the combination of the two licenses. Sonarr: https://github.com/Sonarr/Sonarr. Radarr: https://github.com/Radarr/Radarr.
2. The test data holds titles of releases, taken from public answers of rutracker, kinozal (through Jackett) and nyaa (through animetosho), and one answer of the shikimori API. The titles are short facts. The sources publish no license for them. The data is used for tests only and is not part of the Docker image. Names of uploaders, user ids and website addresses of release groups are removed or invented.
3. The anime id lists of the tests are invented. The names of the works in them are titles only. The service downloads the lists of Fribb/anime-lists and Anime-Lists/anime-lists at run time. These repositories publish no license, so Ongoarr does not ship their data.
