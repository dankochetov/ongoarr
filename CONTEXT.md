# Ongoarr

Ongoarr finds, maps, downloads and follows series and movies. Sonarr and Radarr are the library only. The service is the only part that searches for releases and starts downloads. The owner does the daily work on the page of the service and opens Sonarr and Radarr only for their settings. The release rules want original audio with subtitles, with Russian subtitles above English subtitles.

## Language

### Following

**Series**:
A series as Sonarr knows it, with its seasons and episodes.
_Avoid_: Show

**Anime season**:
One season of an anime as the anime id lists (Fribb and ScudLee) count it, with its own AniDB id. A series can hold several anime seasons, and Sonarr can number them differently.
_Avoid_: Cour, entry

**Episode offset**:
The number that the anime id lists add to an episode of an anime season to get its TVDB episode.
_Avoid_: Offset, shift

**Followed series**:
A series that the owner chose to watch for new episodes. It can have no sources yet. Following ends only when the owner ends it.
_Avoid_: Show, subscription, followed topic

**Followed movie**:
A movie that the owner chose to watch for its first right release. Following ends when a release with known Russian subtitles is imported, or when the owner ends it.
_Avoid_: Subscription, wanted movie

**Release calendar**:
The section of the main page that shows on which day a followed episode airs and a followed movie has its digital release. The word "release" alone still means a torrent.
_Avoid_: Timeline, schedule

**Topic**:
A release page on a tracker. The topic keeps its id, and its torrent is replaced when new episodes come out.
_Avoid_: Thread, release page

**Source**:
A topic that is attached to a followed series. A download link without a topic can also be a source. A topic is a source of one followed series at most. Each source has a priority.
_Avoid_: Subscription, parallel topic

**Nyaa source**:
The source of a followed anime that stands for the nyaa list by AniDB id. It has no topic. It has a priority and an enabled flag. The owner can disable it, change its priority and cannot delete it. Its row on the page has no topic, no check and no move. A disabled nyaa source gets no hourly read and starts no job, also for a missing episode, and searches by hand still show nyaa releases. It exists only for an anime and only while the nyaa provider is on. It takes a missing episode with a release that passes the gate. It replaces a file of a lower priority with a release that passes the gate, without any rule for subtitles or age. It replaces a file of its own priority only when a nyaa job imported the file and the file has English subtitles and no Russian ones: the release needs known Russian subtitles, and the read window is 14 days after the episode aired. When a library file that must stay makes the service refuse a release, the same round plans again without that release, so the next release can give the missing episode. A refused release gets no failed mark and stays a candidate.
_Avoid_: Nyaa topic

**Candidate**:
A topic or a release that the service found for a followed series or movie and took no action on: it became neither a source nor a download. The owner previews it or dismisses it. A dismissed topic does not return.
_Avoid_: Suggestion, proposal

**Active source**:
A source that is not disabled.

**Priority**:
A whole number from 0 to 99 that each source and the nyaa source of a followed series have. A higher priority replaces a library file, and an equal priority never does. Priority alone decides which source replaces a file: subtitle levels, the resolution floor and the version play no role between sources. A source that the owner adds starts at 1. A source that the service adds and the nyaa source start at 0. The priority of a library file is the current priority of the source that delivered it. The job that delivered the episode names that source, also while the source is disabled. That job is the imported job with the latest import time, so a retry of an older job makes it the delivering job when it imports last. A job delivered only the episodes that it imported, and an older job without this list delivered all its episodes. An automatic nyaa job gives the current nyaa priority, also when its release belongs to a source. A one-off download of the owner, which has no source and no site name, gives 1. A job of a deleted source, an older job without a source and a file without a job give 0. A library file that holds several episodes has the highest priority of its episodes, and a replacement needs a higher priority than each of them. The watch rule limits every replacement.
_Avoid_: Rank, weight

**Rank**:
The position of a source among the sources of its followed series. Rank orders only the sources with the same priority. The sources of a series are in the order of priority from high to low, then rank. Checks, the answers of the API and the current source of a season use this order. When several sources get the same missing episode in one check, the first source in this order downloads it. A move swaps the ranks of two sources with the same priority, and a change of priority never changes a rank. The page shows 'Move up' and 'Move down' only for a source that shares its priority with another topic source.
_Avoid_: Order

**Check**:
One look at a source. The service compares the info hash of the current torrent of the topic with the last one that it saw.
_Avoid_: Poll, scan, sync

**Forum feed**:
The public list of the newest topic updates in one forum of a tracker. The service reads it to find new and updated topics without a search.
_Avoid_: RSS, forum list

**Disabled source**:
A source that checks skip until the owner enables it. It takes nothing, and it still protects its files with its priority. The page has the actions 'Disable' and 'Enable'.
_Avoid_: Paused source

**Stalled**:
The state of a followed series when an episode that aired more than three days ago is missing and no source changed in that time. A followed series with no sources is stalled when an episode that aired more than three days ago is missing.

**Winner**:
The source of the job that delivered an episode, as the term Priority describes it. The first import of an episode stays, and a later source with the same episode is ignored. A replacement is the exception: a source with a higher priority than the file puts a new file in place of the first import.

### Episodes

**Episode code**:
The season and episode numbers of a file, written as S02E03, as S02E03-E04 for a file that holds several episodes, or as S01E20-S02E01 when these episodes cross a season end.
_Avoid_: Episode id

**Monitored season**:
A season that the owner wants, marked by the monitored flag of the season in Sonarr. An unmonitored season has no missing episodes and gets no automatic work.
_Avoid_: Wanted season, checked season

**Missing episode**:
A monitored episode that has aired, has no file in Sonarr and is not covered by a running job.

**Absolute number**:
The position of an episode in the whole series, counted across seasons without specials. It is written as #168.
_Avoid_: Global number, overall number

**Bare number**:
An episode number in a file name that has no season, such as "- 03".

**Numbering**:
The way the bare numbers of a torrent are read: as episode numbers of one season, or as absolute numbers that count from a start episode. A source keeps its numbering for later checks.
_Avoid_: Season hint, season setting

**Proposed numbering**:
The numbering that the service proposes for an anime season that the anime id lists (Fribb and ScudLee) do not know. It reads the episodes as the TVDB season after the last season that the id lists map for the series, with the episode offset 0. Nothing downloads until the owner confirms it.
_Avoid_: Guessed numbering, assumed season

**Start episode**:
The episode that the bare number 1 stands for when the numbering is absolute. The default is the first episode of the series.
_Avoid_: Offset

### Mapping

**Preview**:
The file list of a torrent with a proposed episode code for each video file. Nothing downloads before the owner confirms it.

**Mapping**:
The assignment of the files of a torrent to episodes.
_Avoid_: Matching

**Link**:
One pair of a file and an episode inside a mapping.

**Known path**:
A way to a link that needs no question to the owner: an episode code, a 'Season N' word or a season folder in the file path, the confirmed numbering of the source, or the anime id lists. The season in the torrent name is no known path. The top folder that has the name of the torrent is no season folder.

**Auto-mapped file**:
A file whose link comes from the mapping rules of the preview, without an action of the owner.

**Unmapped file**:
A video file that has no link and is no extra. It carries the reason, and no rule selects it.

**Conflict**:
Two selected files that are linked to the same episode.

**Second version**:
A file that replaces an earlier file of the same episode in the same torrent, marked by a suffix such as "v2" in its name. It gets the link of the first version and is not selected.

**Sidecar file**:
A file that is not a video and belongs to one video file, such as a subtitle file or an audio track. It downloads together with that video.

**Shared file**:
A small file that is not a video and belongs to no single video, such as a font. It downloads with any selection.

**Extra**:
A video file that is not an episode, such as an opening or an ending without credits. It never gets a link by itself.

### Downloads

**Provider**:
A place that the service gets releases from, such as a tracker or an index of trackers. Each provider can do a different set of things, for example search by title, read a forum feed or download a torrent.
_Avoid_: Indexer, tracker client

**Release**:
One torrent for a series or for a movie, as a topic holds it at a point in time or as a provider returns it.

**Subtitle level**:
What the service knows about the subtitles of a release. From highest to lowest: known Russian, unseen, English only, none. A release at the level none breaks a release rule.
_Avoid_: Subtitle rank

**Release rule**:
A rule that a release can break. A release breaks a rule when its subtitle level is none, when it is a movie release from a cinema copy or a disc image, when its title does not match the item, or when it is a raw nyaa release. A release that breaks a rule goes to the end of every list with its reason, and it never downloads on its own.

**Gate**:
The conditions that a release must meet before automatic work uses it. The release breaks no release rule. Its subtitle level is known Russian or English only, or it is a nyaa release at the level unseen. Every new file links to an episode through a known path, and the resolution is 1080p or higher. A release that fails the gate stays a candidate. The owner can pick any release on the page.
_Avoid_: Filter

**Track list**:
The subtitle tracks of a nyaa release as the nyaa index reports them, before download: language code, forced flag, name and format. A release can reach the service before the index has built its track list.
_Avoid_: Subtitle list

**Library subtitle list**:
The subtitle streams that Sonarr or Radarr reports for a file in the library. It comes from the media info of the file and is visible only after import.
_Avoid_: File list (a file list names the files of a torrent, not their tracks)

**Release search**:
A search that the owner starts for one season of a series or for one movie. It lists the releases and lets the owner pick one. A release can cover more seasons than the searched one.
_Avoid_: Interactive search

**Search title**:
A title that the service sends to a provider as a query. The owner's own search titles come first, then the Russian title, the romaji title of an anime, the main title of the library and its alternate titles. The owner adds and removes search titles in the release search, and the service stores them for the series or the movie. One search sends the first 3 search titles.
_Avoid_: Query title, search term

**Recommended release**:
The first release of a release search, if it breaks no release rule.
_Avoid_: Best release, top pick

**Detected value**:
A value of a release that the service read from a file list or a track list.

**Assumed value**:
A value of a release that the service took from a title, a tracker tag or a tracker rule.
_Avoid_: Guessed value

**Job**:
One download of selected files from one torrent, followed by the import into Sonarr or Radarr. A job is downloading, imported or failed.
_Avoid_: Task

**Import**:
The step that hands downloaded files to Sonarr for a series or to Radarr for a movie. The library hardlinks them into its folders, and the download client keeps its data.

**Replacement**:
A download that puts a different file in place of an episode file or a movie file that the library already has. For a series, the service starts a replacement on its own only when the priority of a source or of the nyaa source is higher than the priority of the file, or when the nyaa source replaces its own English-only file, and only when the watch rule allows it. For a movie, the rules for subtitles, resolution and version decide, and the watch rule applies too. A check also replaces from an unchanged torrent, for example after a change of priority. When a job of a source imports only some of its episodes, the source gets the failed mark on its stored codes of the other episodes, so it does not download them again until its torrent changes.
_Avoid_: Upgrade

**Watch state**:
What Jellyfin says about one episode or one movie: watched, unwatched or not known. For one user, `Played` true is watched, and `Played` false is unwatched. Every other value is not known: the value is missing, null or not a boolean, or the user has no data for the item. A user can also set `Played` by hand. A playback position plays no role, so an episode that a user started and did not finish is unwatched. For several users, one user with the state watched is enough for watched. Without such a user, one user with a state that is not known, or no user who sees the item, gives not known. Otherwise the state is unwatched. The service replaces a file on its own only when the state is unwatched. One library file can hold several episodes, and one episode that is not unwatched protects the whole file. A torrent file that holds a missing episode and an episode with a library file that must stay is never taken. A decision about a file and the preview of a replacement read Jellyfin again each time.
The page shows a checkmark on an episode with a file that is watched, and the tooltip and the accessible name say 'Watched'. The page shows nothing for any other episode. The page reads its own states for a series only when its answer shows an episode with a file, at most one time in 5 minutes, and a new checkmark can take about 5 minutes to appear. The service keeps these states for up to 1 hour after the last good read, also when no page asks for them, and it forgets a series that nobody asked for during 1 hour. A changed TVDB id of a series starts without kept states. The kept states never decide about a file or a banner.
_Avoid_: Played state, progress

**Hint**:
The note on the card of a followed series or movie that a candidate is better than a file of the library. A candidate is better when its subtitle level is higher, or when the levels are equal and its resolution is higher. The hint takes no action. Only the owner starts the replacement.
_Avoid_: Suggestion, upgrade notice

### Library

**Library**:
The place that keeps the files of series and movies, with their metadata and file names. Sonarr is the library for series, and Radarr is the library for movies.

**Movie**:
A movie as Radarr knows it.
_Avoid_: Film

### Settings and notifications

**Setting**:
One value that tells the service how to work, for example the address of Sonarr or the check interval. The owner changes it in 'Settings'. A value that the owner saved there is used before the value of the environment variable with the same purpose. An empty setting means the value of the environment variable, or the default. The port and the path of the database are shown there and can be changed only by their environment variables.
_Avoid_: Config, option, preference

**Setup**:
The modal that leads the owner through the settings of the first start, one service at a time: Sonarr, qBittorrent, Jackett and providers (required), then Radarr, Jellyfin and Notifications (optional), and an end step. It opens by itself when the first state answer after a page load names missing settings, and the banner of the missing settings opens it again. It saves each step with the same save as 'Settings'. The service does not store that the setup ran, so it is not a mode or a state of the service.
_Avoid_: Wizard, onboarding, installer

**Notification**:
One Telegram message that the service sends to the owner. All notifications go to one chat. One switch turns all notifications on or off.
_Avoid_: Alert, push

**Notification kind**:
The reason for a notification. Each kind has its own switch. 'New content' is a job that ended as imported, also for a replacement, and it is the only kind that is on at first. 'New candidates' is one notification for a followed series or movie after a round that found new candidates for it. 'Failed jobs' is a job that ended as failed, also after a retry. 'Stalled series' is a followed series that became stalled.
_Avoid_: Topic, event, channel
