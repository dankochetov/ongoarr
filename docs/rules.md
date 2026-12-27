# Rules

This file describes the rules that Ongoarr uses to find, map, download and replace releases of series and movies.

For setup, see the [README](../README.md). For Sonarr, Radarr, Jackett and qBittorrent, see the [service guide](services.md).

Sonarr is the library for series, and Radarr is the library for movies. A library file is a file that Sonarr or Radarr has. The service is the only part that searches for releases and starts downloads.

The service is built for trackers such as rutracker and kinozal. On those trackers a topic keeps its id, and the torrent in it is replaced when new episodes come out. The service follows the topic and downloads only the files of the missing episodes.

The service never reads a video file, has no mount of the media folder and never reads a topic page.

## Release rules

The service wants original audio with subtitles. A list of releases has this order:

1. Releases that break no release rule come first.
2. A higher subtitle level comes first. From the highest to the lowest, the levels are known Russian, unseen, English only and none. The level unseen means that the service cannot see the subtitles of the release.
3. A higher resolution comes first.
4. For a series, a release that covers more missing episodes of the searched season comes first. Then a release from the group of the library files of that season comes first.
5. A release with more seeders comes first.

A movie list uses the steps 1, 2, 3 and 5.

A release breaks a release rule in these cases:

1. Its subtitle level is none.
2. It is a movie from a cinema copy (CAM, TeleSync or TeleCine) or a disc image.
3. Its title does not match the item. One title of the release must equal a search title, and the years of the release must fit the years of the item.
4. It is a raw nyaa release.

A release that breaks a release rule goes to the end of every list with its reason. It never downloads on its own.

Before automatic work uses a release, the release must pass the gate. The gate has these conditions:

1. The release breaks no release rule.
2. Its subtitle level is known Russian or English only. A nyaa release with the level unseen also passes.
3. The release does not list audio tracks without an original track.
4. Every new file links to an episode through a known path.
5. The resolution is known and is 1080p or higher.

A release that fails the gate stays a candidate. You can pick any release on the page.

## Providers

A provider is a place that the service gets releases from. The setting `PROVIDERS` turns providers on and off. By default all three are on.

- **rutracker** searches by title and downloads torrents through Jackett. At most one time in 55 minutes, which is about one time each hour, it reads the public forum feed of each forum in `RUTRACKER_FORUMS` (default `1106`) and of each forum that holds a source. A check of a rutracker source first reads the public hash list of the forum. It downloads the torrent only when the info hash changed, or when the check needs the files of an unchanged torrent to replace a library file.
- **kinozal** searches by title and downloads torrents through Jackett. A check of a kinozal source downloads the torrent and compares the info hash.
- **nyaa** reads the anime index `feed.animetosho.net` by the AniDB id of an anime season. A search reads at most 3 anime seasons. Before the download, it also reads the subtitle tracks of each release. If the anime has no AniDB id, or if the read fails, it reads the nyaa RSS feed by title. Nyaa searches only anime. A movie gets a nyaa read only when it is an anime movie with an AniDB id.

A search reads the first page of the results of each query. A query holds a title only, never a season or an episode number. The search titles come in this order:

1. The titles that you added in the release search.
2. The Russian title. For an anime it comes from Shikimori. For another item it is the first title of the library with Cyrillic letters.
3. The romaji title of an anime.
4. The main title of the library.
5. The other titles of the library.

A title that differs from an earlier title only in letter case or punctuation is dropped. One search sends at most 3 queries to each provider.

A release search runs on the providers in these cases:

- You start it.
- One time each day for a stalled followed series that has a missing episode. It searches the last season with a missing episode.
- One time each day for a followed movie, while Radarr gives the movie the status `inCinemas` or `released`.

The service keeps the result of a read of a provider for 10 minutes. 'Search again' and the daily searches read every provider again.

## Following

You follow a series or a movie with the switch 'Follow the series' or 'Follow the movie' in the add modal, or with 'Follow' on a card of the Library page. You end the following with 'Stop following the series' or 'Stop following the movie'. The following of a series ends only when you end it. The following of a movie also ends when the service imports a release with known Russian subtitles. The monitored flag of a movie in Radarr always equals its following. An item that is not followed gets no automatic work.

A round is one run of the automatic work. It starts one time in each check interval. The setting `CHECK_INTERVAL_MINUTES` ('Check interval in minutes') sets the interval, and the default is 60.

### Sources and priority

A followed series can have sources. A source is a topic on a tracker, or a download link without a topic. In each round the service checks every active source of every followed series. A disabled source is skipped, but it still protects its files with its priority.

If the torrent of a source changed, the service maps every video file to an episode. It downloads only the files of the missing episodes. The subtitle and audio files of those episodes come with them, and so do small shared files such as fonts.

Each source has a priority, a whole number from 0 to 99.

- The service checks the sources of a series in the order of priority from high to low, then by rank. When several sources have the same missing episode, the first source in this order downloads it.
- A move changes the ranks of two sources with the same priority only.
- Each source row has a number field for the priority. The page saves the priority on Enter and when the focus leaves the field. Escape gives the stored value back.
- 'Move up' and 'Move down' show only for a source that shares its priority with another topic source.
- The nyaa row stands after the topic sources with the same or a higher priority.
- A source that you add starts at the priority 1. A source that the service adds starts at 0. The nyaa source starts at 0.

### Candidates and automatic sources

The service finds candidates for a followed series from the forum feed, from the daily search of a stalled series and from the add search. Only new entries of the forum feed become candidates.

A series is stalled when a monitored episode that aired more than three days ago is missing, and one of these cases is true:

- No active source covers the season of the episode.
- Every active source that covers the season has not changed for three days, and none of them has the episode.

A candidate can become a source on its own. The release must pass the title part of the gate and must not be a nyaa release. It must not need a numbering that only you can confirm. It must not have failed the gate with its current info hash. A series that has ended gets no automatic source, and an unmonitored season gets none. The candidate must also have one of these reasons:

1. The season has no active source, and the candidate covers a missing episode of the season that aired after the following started.
2. The series is stalled, and the candidate covers such an episode.
3. The candidate has known Russian subtitles and covers the season, and the current source of the season has English only or unseen subtitles. The current source is the active source of the season that the checks use first.

The service then previews the candidate like you do and applies the gate to its files. A candidate that fails stays a candidate, with the reason. A new automatic source gets the priority 0, so it replaces no library file. Its job takes the missing episodes that the preview selects, also the ones that aired before the following started. A round adds at most one new source for a season.

Every other candidate stays on the card until you preview it or dismiss it. A dismissed topic does not return.

### Anime and nyaa

nyaa is a source of each followed anime while the nyaa provider is on. It has a priority and an enabled flag, and its row on the card is 'The nyaa list'. You can disable it and change its priority. You cannot delete, check or move it. The add modal shows 'Use the nyaa source' and its priority for a followed anime. The priority also counts while nyaa is off.

For a followed anime, the service reads the nyaa list at most one time in 55 minutes, when the anime has an episode to read. These episodes are:

- A missing episode.
- An episode with a file of a lower priority than nyaa.
- An episode with a file that a nyaa job imported, that has English subtitles and no Russian ones, and that aired in the last 14 days. After 14 days, or after a release with known Russian subtitles is imported for the episode, the reads stop.

A nyaa release that passes the gate starts a job in the same round. For a missing episode, the job starts only when the episode aired after the following started. A series that has ended gets no nyaa job, and its releases stay candidates. A disabled nyaa source gets no read and starts no job. The search by hand still shows nyaa releases.

When a library file that must stay makes the service refuse a release, the same round tries the next release for the missing episode.

### Movies

The first daily search of a followed movie stores its releases as candidates. A release from the add search or from the first daily search never downloads on its own. For an anime movie with an AniDB id, the service also reads the nyaa list at any movie status.

Later, the service downloads the first release that passes the gate when the movie has no file. The release must be new since the following started, and it must not have failed with its current info hash. The torrent must hold exactly one video file of the movie. The service downloads nothing while a job of the movie runs or when the newest job failed.

A movie that has a file gets a replacement on its own in this case only: the library file has English subtitles and no Russian ones, and the release has known Russian subtitles, passes the gate and is the same version. The replacement also needs the recycle bin paths and the watch rule below.

### Replacements

A replacement puts a new file in place of a library file. The priority decides which source replaces a file.

- A source of a series replaces a file only when its priority is higher than the priority of the file. An equal priority never replaces.
- The priority of a file is the current priority of the source that delivered it. The job that imported the episode last names that source, also while the source is disabled. A retry of an older job can become that job. A job counts only for the episodes that it imported.
- A nyaa job always has the nyaa priority.
- A one-off download that you start counts 1.
- A file of a deleted source, a file of an older job without a source and a file without a job count 0.
- A library file with several episodes has the highest priority of its episodes.
- Subtitles, the resolution and the version play no role between sources. The service does not check the original audio of a source.
- A check also replaces from an unchanged torrent, for example after you changed a priority. It replaces a file one time, because after the import the file has the priority of the source.
- When a job imports only some of its episodes, its source gets the failed mark on the other episodes until its torrent changes.

The nyaa source replaces a file of a lower priority with a release that passes the gate. It replaces a file of its own priority only in this case: a nyaa job imported the file, the file has English subtitles and no Russian ones, and the release has known Russian subtitles and is the same version. A file with an unknown origin has the priority 0, so nyaa does not replace it at its default priority.

When a candidate is better than a file in any other case, the card shows a hint. A candidate is better when its subtitle level is higher, or when the levels are equal and its resolution is higher. Only you start the replacement.

Sonarr and Radarr move the replaced file to their recycle bin. You set the recycle bin path and the cleanup days in Sonarr and Radarr. The page advises a cleanup of 14 days. If the recycle bin path of Sonarr or Radarr is empty, or if the service has not read the paths yet, Ongoarr does not replace files with better versions, and the main page shows a banner. A check does not hold a changed torrent for this reason. The next check replaces the file from the unchanged torrent when the path is set. A replacement that you start by hand does not need the path, but then Sonarr or Radarr deletes the old file permanently.

### Watch rule

The service never replaces a file on its own when a Jellyfin user watched the episode or the movie. This covers the checks of sources, the nyaa jobs and the following of movies. A candidate that becomes a source on its own never replaces a library file. The service reads the watch states from Jellyfin, and only when a replacement is possible. It matches a series by its TVDB id and a movie by its TMDB id.

- An item counts as watched when one user has `Played` true. A user can also set this by hand in Jellyfin.
- An item counts as unwatched only when at least one user sees it in Jellyfin, and each of these users has `Played` false.
- In every other case the state is not known, and the service replaces nothing. For example, the item is not in Jellyfin, a user has no clear `Played` value for it, the key is empty, or one read failed or gave an incomplete list.
- The service does not read the playback position, so an episode that a user started and did not finish is unwatched.
- The next check asks again, also for an unchanged torrent. A replacement that an unknown state stopped happens when the state becomes known.
- One library file can hold several episodes. One watched or unknown episode protects the whole file.
- A new file that covers several episodes is taken only when the library file of each of its episodes is missing or replaceable by the priority of the source. This rule also applies to a job for a missing episode.
- A download of missing episodes that replaces nothing needs no Jellyfin.
- These decisions keep no watch state between checks.

While the key is empty or the last read failed, the main page shows a banner. Without a Jellyfin key Ongoarr does not replace files with better versions. The banner for a missing key says 'Watch status functionality is limited, because Jellyfin is not connected.' The banner for a failed read says 'Watch status functionality is limited, because Ongoarr cannot read Jellyfin.' and shows the error text. Both have a button 'Learn more' that opens a dialog 'What Jellyfin adds'. The dialog tells what Jellyfin changes and how to connect it, and its button 'Open Settings' opens 'Settings'. Only the banner for a missing key has a button 'Dismiss'. The browser remembers the choice, and the banner for a failed read cannot be dismissed.

For a job that the service started, the import reads the watch state again when the episodes or the movie of the job have a file at that moment. If the file was watched in the meantime, the job fails and the library file stays. If the state is not known, the job waits, and the next pass of the loop tries again. A job that you started or retried skips this check.

You can still replace a watched file by hand. Each preview of a replacement reads Jellyfin. On an episode with a file, it shows 'Watched' or 'Watch status is not known' and starts the episode unselected. An unwatched episode has no note and can start selected.

### Checkmarks

The page shows a checkmark on each episode with a file that a Jellyfin user watched. You see it in the season strips of the series cards and of the detail page, and in the release calendar. The tooltip of the episode says 'Watched'. Every other episode has no checkmark.

- The service reads Jellyfin for a series only when the answer shows an episode with a file of that series.
- It reads each series at most one time in 5 minutes, also after a failed read, and it keeps the states in memory.
- The read runs in the background, so a slow or failed Jellyfin never delays the page.
- The first answers after a start have no checkmarks, and a new checkmark can take about 5 minutes to appear.
- The page keeps the last known checkmarks for up to 1 hour after the last good read, also when no page asks for them in that time. After that hour, or when the TVDB id of the series changes, the page shows none until a read works.
- The service forgets a series that nobody asked for during 1 hour.
- These kept states are only for the page. A replacement, the check before the import and the preview of a replacement always read Jellyfin again.
- A failed read for the page does not change the banner. The log holds one warning for each series and each error text of the failed reads of the page.

### Import

When the download is complete, the service imports the files through the manual import of Sonarr or Radarr in copy mode. qBittorrent keeps its data.

## Adding a series or a movie

The plus button in the top bar opens the add modal. It has these steps:

1. Search Sonarr and Radarr by title. A result that the library already has opens its detail page with 'Open the page'.
2. Choose the seasons to monitor in Sonarr. Every season starts checked.
3. Choose one season to search now, or press 'Skip'. This step adds the series to Sonarr. 'Skip' adds the series and searches nothing.
4. Pick a release in the release search and confirm its preview.

A movie or a series with one season skips the steps 2 and 3. A movie uses the button 'Add and search'.

The switch 'Follow the series' or 'Follow the movie' starts on for a series that has not ended. For a movie it starts on when Radarr gives the status `tba`, `announced` or `inCinemas`.

The add itself downloads nothing and starts no search in Sonarr or Radarr. A download starts when you confirm a release, or later by the rules of a followed series.

## Pages

The service serves its pages on the port that `PORT` sets (8080 by default). The top bar has the logo and the name, which open 'On air', the links 'On air' and 'Library', the plus button, the activity button and the gear for 'Settings'. The activity button shows a pulsating blue dot while at least one download runs, and a red number for the failed jobs that need attention.

'Settings' has a row with the button 'Install as app'. The button opens a modal above 'Settings' with short steps for the device. On an iPhone or an iPad in Safari the steps are 'Share', 'Add to Home Screen' and 'Add'. In another browser on iOS, including the browser inside another app, the modal asks for Safari and shows no steps. On Android and on a computer the modal shows the button 'Install' when the browser offers the install. Without that offer, Android shows the steps of the browser menu, and a computer shows notes about Chrome, Edge, Safari and Firefox. When the page does not run in a secure context, the modal adds a note that the app installs only from an HTTPS address. On Android the note says: 'Chrome on Android installs the app only from an HTTPS address. Over HTTP it adds only a shortcut.' If the browser refuses the install prompt, the modal shows the manual steps. The first visit from an iPhone, an iPad in Safari or an Android phone also shows a banner with the button 'How to install' and a close button above the content of every page. Closing the banner, or opening the steps from it, hides it for good in this browser. The page shows neither the row nor the banner while it runs as an installed app, and the banner never shows in a browser that cannot install.

Without a connection, a page that is opened in a secure context shows an offline page with the text 'Ongoarr is not reachable.' and the button 'Try again'. A service worker supplies it, and the worker caches no other file and no answer of the API. The state answer carries a `buildId`, which is a hash of the built `index.html` and is an empty string when no build exists. When a later answer has another non-empty `buildId` than the first one of the page, the page reloads: at once when no dialog is open and the focused field has no text, otherwise at the next answer that meets this, or when the app returns to the foreground. One build id causes one reload for each browser tab session.

The page 'On air' shows followed items only.

- The section 'Release calendar' shows on which day a followed episode airs and a followed movie has its digital release. At the start it shows today in the middle column. The box shows as many day columns as fit at a minimum width of 52 px, at most 15. Each column head shows the weekday, the short month name and the day number.
- You move the days by a drag with the mouse, a swipe, the horizontal scroll of a trackpad, the two round arrow buttons over the box or the Left and Right arrow keys. The arrow buttons show while the pointer is over the calendar or the focus is inside it, and a button at its limit stays hidden. A button or a key moves by 7 days, or by the number of shown columns if that is smaller, and the columns slide to the new place in a short animation. The animation is off when the system asks for reduced motion. The days stop at the first and at the last known date. Every followed series with an episode that has an air time and every followed movie with a digital release date has a lane for every position of the days, also when the lane has no mark in the shown days. The calendar says that no followed episode or movie has a known date only when there is no lane at all. The button 'Today' beside the title shows only while the days are moved, and a reload starts at today.
- A followed movie with a digital release date has its own lane. Its mark has the text 'Release' and stands on the day that Radarr gives, with no shift by time zone.
- Followed series and followed movies share one list of lanes. The lanes with an event today or later come first, the soonest next event first. Then come the lanes with only past events, the latest event first. Equal times are sorted by title. Every known event counts, so the order does not change while you move the days.
- The section 'Followed series' has one card for each followed series. A card has a strip of the episodes of each monitored season. The color of an episode says whether the library has it, whether it is missing or downloading, and whether it has not aired yet. The card also shows the sources, the candidates and the hint.
- The section 'Followed movies' has one card for each followed movie. A card shows its status line, its file row, its candidates and its hint.

The page 'Library' lists every series and every movie of the library as a poster grid. It has the tabs 'Series' and 'Movies', a filter by title and a sort by title, date added or year. The tab 'Movies' shows only when Radarr is set up. A tile opens the detail page of the item, which has its own address. On these pages you can follow an item, change the monitored seasons and start a release search.

From the cards and the command palette you can also:

- Preview a magnet link, a topic link, a .torrent file, a torrent that qBittorrent already has or a release from the search, and download the selected episodes.
- Add a source, disable and enable it, change its priority, move it among the sources with the same priority, check it at once and delete it.
- Add and remove search titles in the release search.
- List the jobs, and run a failed job again.

## Update notice

One time per day, and a short time after the start, the service asks `api.github.com` for the latest release of Ongoarr. The request has the headers `Accept` and `User-Agent: ongoarr` and sends no version and no identifier. The tag of the answer, for example `v0.1.3`, is compared with the running version number by number. A tag that is not three numbers counts as no newer version. A failed request, a rate limit or a wrong answer is ignored, and the last known result stays. The result lives in memory only, so a restart forgets it until the next check.

The setting `CHECK_FOR_UPDATES` ('Check for updates' in 'Settings') turns the check off. It is on by default. While it is off, the service sends no request and reports no newer version. A change in 'Settings' acts at once, and turning the check on starts a check at once.

When a newer release is known, the state answer holds its version and its address. The main page shows an information banner 'Ongoarr 0.1.3 is available.' with the link 'Release notes' and the button 'Dismiss'. The browser stores the dismissed version under the key `ongoarr.releaseBannerHidden`, so the banner returns for the next release. While this banner shows, the install banner does not. 'Settings' shows the notice 'Version 0.1.3 is available.' with the link 'Release notes' and the command `docker compose pull && docker compose up -d`. When the major or minor number of the release differs from the running version, the sentence 'Change the image tag in compose.yml to 0.2 first.' (with the numbers of the release) comes before the command. A failed check is tried again after one hour. Ongoarr does not update itself.

## How it gets the torrent of a topic

A tracker download link needs a logged-in session. For a topic, the rutracker provider and the kinozal provider search Jackett for the search titles of the item and take the result with the same topic id. A download link without a topic is downloaded directly.

## Episode mapping

The preview lists every file of a torrent and proposes an episode code for each video file. Nothing downloads before you confirm it. A file name can hold an episode code such as `S02E03`. A bare number such as `- 03` needs a numbering. The numbering reads bare numbers as episode numbers of one season, or as absolute numbers that count from a start episode. The preview names the numbering and says where it comes from, and you can change it. A video file that gets no episode is an unmapped file, and the preview shows its reason. You can correct every episode code by hand before the download starts.

An anime file maps through its anime season, which the anime id lists of Fribb and ScudLee give. If the lists do not know the anime season, the service proposes a numbering, and nothing downloads until you confirm it. The season in the name of the torrent is no known path. If that season contradicts the anime season that the title matches, the lists do not count for this torrent.

A source keeps the numbering that you confirmed, and later checks map the files with it. If a changed torrent has a new unmapped file, the source shows 'Mapping needs a check' and downloads nothing. The mark ends when you confirm the mapping of the source, or when a later check finds another change of the torrent without a new unmapped file. The other sources of the followed series continue.

## Notifications

The service can send messages to one Telegram chat. The group 'Notifications' in 'Settings' has the switches.

1. Open Telegram, write to `@BotFather`, send `/newbot` and answer its questions. BotFather gives you the bot token.
2. Write one message to your bot. Then open `https://api.telegram.org/bot<token>/getUpdates` in a browser and find `"chat":{"id":...}`. That number is the chat id. A group has a negative id.
3. Turn on the main switch 'Send notifications'. It is off at first. The other settings of the group, and the button 'Test', show only while it is on. Enter the token and the chat id, and press 'Test' in the group. The bot sends a test message, also before you save. 'Test all' never sends it.
4. 'New content' sends a message when a job imports a file. It is on at first. 'Failed jobs' sends a message when a job fails. It is off at first.
5. 'New candidates' sends one message for a followed series or movie when a round finds new candidates for it. It is off at first. A candidate that the service already stored, a dismissed release and a search that you start yourself send nothing.
6. 'Stalled series' sends a message when a followed series becomes stalled. The section 'Candidates and automatic sources' defines this state. It is off at first. The service stores the state of each series at the end of every round, also while this switch is off. Turning the switch on sends nothing for series that are stalled already. A series that you start to follow sends nothing for its first stored state. A series that stays stalled sends one message only.

Every message except the test message is a picture with a caption. The picture is a card of 1200 by 630 pixels that the service draws. It shows the poster and the backdrop of the item, a status in the color of the kind (green for new content, red for a failure, amber for a stalled series, blue for candidates), and the title. The caption has a bold first line, an empty line, and the details. A new episode says which episodes arrived and how many episodes the season has, for example "Episodes 4-6 of 9 · Season 1". A failed job names the failed step, the reason and the episodes. A stalled series names the missing episodes. New candidates say how many there are. The service adds no release name, file name or candidate name of its own. The reason of a failed job is shown as the job reported it. The card shows no title when the title has letters that the card fonts do not cover, for example kanji. The caption keeps the title.

Under the picture is the button 'Open in Ongoarr'. It opens the detail page when the service knows the address of the page. The setting 'Address of this page' gives it. If it is empty, the service uses the address of the browser that opened 'Settings' last. Without an address, the message has no button. If Telegram refuses the picture with the button, the service sends it again without the button and with the address as the last line of the caption. If the service cannot draw the picture, or the picture fails to go out, the service sends the same facts as a plain text message, with the address as the last line. 'Settings' then shows the reason as the last error, and says that the message was sent as text. The same happens after a timeout, a network failure or an answer that is no JSON. The service does not send the picture again then, so a picture that arrived before a timeout can be followed by one text message. A message that Telegram does not accept is lost. 'Settings' shows the last error with its time, and the next message that Telegram accepts clears it.

## Behavior to know

- The service never deletes a library file and never removes a torrent together with its data. When it removes a torrent entry from qBittorrent, it always keeps the files. In a replacement, Sonarr or Radarr moves the old file to its recycle bin when the recycle bin has a path. Without a path they delete the old file permanently.
- It adds a new torrent to the qBittorrent category `ongoarr` as a stopped torrent, sets the file priorities and then starts the torrent, so that no unwanted file downloads. A file that is not wanted but already has data keeps its priority, and so does a file that another running job needs. Do not use this category in the download client of Sonarr or Radarr. Then they do not try to import these torrents a second time.
- Nothing reaches qBittorrent before you confirm a mapping and start the download. A magnet link is the one exception, because only a BitTorrent client can turn a magnet link into a file list. For the preview the service adds an entry to qBittorrent, waits for the metadata from the swarm, exports the .torrent and removes the entry again without its files.
- A magnet link of a release with few seeds can need longer than the 90 seconds that the preview waits. Try again, or use the topic link or the .torrent file.
- An entry that is already stuck in qBittorrent without a file list gets replaced when you download the same torrent from its topic or its file.
- The service stops at once when Docker stops the container. A running download continues in qBittorrent, and the service imports it after the restart.
