# DizzyAGE Web

<a href="https://altsoph.com/pp/dizzyageweb/"><img src="assets/logos/tail.png" width="360" alt="DizzyAGE Web — Dizzy on the Jabberwock’s tail"></a>

Play DizzyAGE adventure games in your browser. Open **index.html** directly: no server, installation, account or network connection is required.

[Play online](https://altsoph.com/pp/dizzyageweb/) · [GitHub repository](https://github.com/altsoph/DizzyAGEWeb) · [Downloads and releases](https://github.com/altsoph/DizzyAGEWeb/releases) · [Original projects and community](#original-projects-and-community)

## Play

1. Download or copy this folder, keeping its files together.
2. Open `index.html` in a recent desktop Chrome or Safari.
3. Choose a game's **ZIP** or **PAK**, then press **Load game**.
4. Click the game to play. Use its own menu to start a new adventure.

Arrow keys or WASD move and navigate menus. Up/W and J provide jump input; individual games decide when jumping is allowed. Enter or Space is the action key. Escape opens the game's menu. Clicking outside the game pauses input and playback; click it again to continue.

The player also works on ordinary static hosting. It does not need a backend. See [HOSTING.md](HOSTING.md) for the complete file list. Manual testing includes Windows 11 / Chrome, macOS / Chrome and macOS / Safari. Mobile support is not claimed.

See [COMPATIBILITY.md](COMPATIBILITY.md) for the DizzyAGE 2.4 audit, confirmed test coverage and outstanding differences. This port does not yet claim complete compatibility with every game.

## Game library and archive URLs

**Game library** lists classic remakes in series order and fan favourites by release year. The links go to the original Yolkfolk releases. The library does not bundle or mirror those releases. Download a ZIP, then choose **Open game**. The year shown is the release year of the listed remake or fan game.

Yolkfolk currently does not send cross-origin permission headers, so browsers cannot load those archives directly into this player. Its normal download links still work.

**Open URL** accepts a direct HTTP(S) ZIP or PAK URL. Downloads show progress, can be cancelled, and are limited to 512 MiB. A failed or cancelled download leaves the existing game in place, paused. Successfully loaded remote games also start paused; click the screen to enable playback. The archive host must allow CORS for the player's origin, or the file must be served from the same origin. On HTTPS hosting, use HTTPS archive URLs. No proxy or backend is used. Requests omit cookies and referrers. Opening local files and ordinary gameplay still require no network.

The editable list is **`data/library.json`**, embedded into the page at build time. Add a record with a stable `id`, `group` (`classic` or `fan`), `title`, `year`, `author`, `version`, `url`, `page` and optional `filename`, `bytes` and `note`. `browserLoad: true` adds a Load game button for a compatible, CORS-enabled or same-origin game archive. Leave it false for download-only links or unsupported originals. Use `downloadLabel` for formats other than ZIP. Keep classics in series order and fans in year/title order, then run `npm run build`. Link checks are recorded in `data/library-link-check.json`; they check HTTP responses, not every game's complete playthrough.

## Appearance

The player uses the red ribbon frame from Dizzy X – Journey to Russia, cartridge tabs, gold accents and the Perch (tail) mascot logo. This appearance is fixed; older browser appearance preferences have no effect. There is no appearance configurator in the player.

The Dizzy/Jabberwock logo appears on the empty game screen, in miniature in the credits footer, and on the social preview card. It disappears from the game screen when a game loads. The page styling never recolours or filters the game canvas. PNG originals and the built-in image-generation prompts are in `assets/logos/`; frame provenance is in `assets/skin/sources.json`.

## Player tools

The four main tabs are **Game**, **Map**, **Dialogues** and **Saves**. Leaving Game pauses the simulation clock and music. Return to Game and click the screen to continue, or use Return to game in Dialogues. The tab bar supports Left/Right, Home and End.

**Save state** and **Load state**, browser session recovery and native save files are together in Saves. Volume, game language, full screen and Restart are on Game.

**Clear game**, beside Load game, unloads the current game, clears the selected file and removes its automatic reload checkpoint. The page returns to the empty start screen and stays empty after reloading. Native game save slots, previous-version backups, downloaded state files, the volume setting and the Remember session preference are kept. Any progress that exists only in the current session is discarded; use Save state first if you want to resume it later. If browser storage cannot be cleared, the current game stays paused and an error is shown.

**Map** includes 25%, 50%, 75% and 100% of the original artwork, alongside the miniature overview. If a map exceeds the bitmap limits at the selected resolution, the player selects the largest smaller supported scale and states the change above the map. The selector and PNG export use that actual scale; room coordinates and exploration history stay unchanged.

- Volume (initially 50%), mute and full screen.
- Remember the loaded game and progress after reloading the page.
- Export and import a complete `.dizzy-state` snapshot, including the game files.
- Import and download the game's native `.gam` save slots.
- Switch English/Russian in compatible bilingual packages.
- Dialogue journal and discovered-room map.
- Map preview, 25%, 50%, 75% and full-size views, with PNG export.

Room totals are derived from game data; an estimate is labelled as such. The game's own menus and saves remain available.

## Audio

YM and STC audio is synthesized in pure JavaScript using Ayumi; compressed YM files use the Lhasa LH5 adapter. WAV/OGG/MP3 use browser decoding, and MOD/IT/XM/S3M use libopenmpt. Chip music is prepared in a worker before play; synthesis does not run in the game update loop. Existing music positions, loop points, duration and saved states are retained. The waveform/filtering differs from versions through 1.1.19.

To reproduce the native synthesis check, compile the pinned upstream Ayumi C core with `tools/ayumi-reference.c` (the command is in that file), then run `node tools/check-ayumi-native.mjs /path/to/ayumi-reference`. The ordinary test suite uses retained synthetic output from this independent C reference and needs no C compiler or game music. Upstream revisions and input hashes are under `src/engine/vendor/`.

## Reporting a bug

Use **Report a bug** in the page header, or [open a GitHub issue](https://github.com/altsoph/DizzyAGEWeb/issues/new?template=bug_report.yml). Include the steps, what you expected and what actually happened. The preview adds the player version, game/archive name, browser, room, last error and a small audio diagnostic summary when available.

**Email report** opens a draft addressed to altsoph@gmail.com in your mail application. It does not send automatically. You can also copy or download the report and send it manually. Long email drafts are shortened; attach the downloaded text for the complete report. No game archive or saved state is attached automatically. A portable `.dizzy-state` includes the game files, so do not post one publicly without considering their distribution terms.

## Saving progress

**Remember session** stores the last game and a checkpoint in this browser. Checkpoints are taken periodically and when play pauses. Large game states are checkpointed while paused to avoid interrupting play. **Save state** downloads a portable backup; **Load state** opens it without requiring the original game archive.

Native save slots are kept independently of the reload checkpoint. Exported `.gam` files can be imported under **Saves** and loaded through the game's own menu. Loading an unrelated game does not overwrite that game's slots.

Browser storage can be cleared or unavailable in private browsing. Local files and hosted pages may have separate storage; some browsers share storage between local copies. Two tabs can replace the remembered session, so only one should be used for automatic recovery. Download a state before moving folders, changing browsers or clearing browser data. Storage keys used by this player are separate from other player applications; existing portable state files and native saves can be imported.

## Compatibility

This is a JavaScript implementation of the DizzyAGE/GS9 runtime, using Canvas and Web Audio. No WebAssembly, native executable, Spectrum CPU emulation, CDN scripts or remote processing is used. ZIP files can contain a PAK or unpacked game data. Supported bilingual packages provide language variants and compatibility metadata.

Spectrum TAP/SNA/Z80 images and Windows executables are not game packages for this player. Load a DizzyAGE conversion when one is available. Browser audio-codec support varies. This is an independent player; compatibility with every fan game's custom behaviour is not guaranteed.

Music supports Ogg, WAV, YM and tracker modules (MOD, IT, XM, S3M). Tracker music is streamed through a bundled JavaScript decoder on the audio thread, without pre-expanding the full soundtrack into memory. It works in the directly opened local page and on HTTPS or localhost; AudioWorklet is unavailable on insecure remote HTTP. The mixer is libopenmpt, rather than the original DUMB library, so tracker output is not claimed to be bit-identical to native DizzyAGE.

Old state files remain loadable. For snapshots from before tracker support, newly supported songs are restored alongside existing music files in the same loaded folder and group. Previously unloaded groups stay unloaded. If the old player already discarded a request for an unsupported song, that song starts when the game next requests it; the player does not guess the track or replay room/quest scripts to recover it. The game archive and gameplay state are unchanged.

Clicking the game or Sound, and returning to an already active game tab, attempts to resume interrupted browser audio. State exports include the browser's audio state, output clock and volume values to help investigate sound failures that do not reproduce after loading a save.

Unsupported audio files and requests for missing tracks/effects appear under **Audio warnings**, with filenames or IDs. Repeated requests are grouped. An intentional stop-music request does not raise a warning; the game's fade and playback rules remain unchanged. Corrupt supported files stop loading with the specific filename and decoder error.

For a read-only audit of a local game collection, run `python tools/inventory-audio.py /path/to/games --output /path/to/audit`, then `python tools/decode-audio-audit.py /path/to/audit`. The second step needs Python Playwright, Chrome, the npm build dependencies and a current `npm run build`. It uses an isolated offline browser and the player's actual decoders. WAV/OGG/YM are fully decoded; tracker files are parsed and their first ten seconds rendered. Reports distinguish decode errors, unsupported candidates and ignored companion files. Nested distributions and language copies are counted as package editions, with identical audio bytes deduplicated; these checks do not certify every gameplay transition or musical fidelity. Keep the generated corpus outside this repository.

## Build from source

The checked-in `index.html` is ready to play. Node.js is needed only to rebuild it:

```sh
npm ci
npm run build
npm test
npm run check
```

Use Node.js 22 or later. `tools/build.mjs` embeds the application, three general worker programs and the tracker decoder into a classic script in `index.html`. Workers start from local Blob URLs; the tracker audio worklet uses an embedded data URL for direct-file compatibility. No web server or remote module loading is needed. Styles, icons and credits are local files in `assets/`. The checked-in tracker decoder can be regenerated with `python tools/vendor-openmpt.py`; this development-only command downloads the pinned upstream JavaScript release.

The editable template is `index.template.html`; runtime source is in `src/`. Edit these files and rebuild rather than editing the generated page. The build is deterministic and does not include timestamps or machine paths.

The optional browser smoke tests use Python, `pip install playwright`, and an installed Chrome or Edge. They accept a game archive as a fixture; personal saves and test outputs are excluded from the repository. See `tools/browser-smoke.py --help` for offline gameplay, tabs and saves, and `tools/library-smoke.py --help` for library search, fixed appearance, URL loading and Clear game with native-save preservation. The latter creates a temporary local HTTP test fixture and shuts it down afterwards; it is not a player dependency. Reports and downloads go into the ignored `test-results/` directory.

## Social previews

The player and credits page include static Open Graph metadata and X/Twitter large-image card tags. They share `assets/social-preview-github.png` (1200 × 630), with the Perch logo, red ribbon frame, project name, altsoph attribution, DizzyAGE credits for Alexandru and Cristina Simion, and Dizzy credits for Philip and Andrew Oliver. The tags work without running JavaScript. The new image filename also distinguishes this card from the earlier cached artwork.

The public address is configured in **`site.json`**, initially `https://altsoph.com/pp/dizzyageweb/`. To move the site, change `url` there and run `npm run build`. The build updates the canonical page URLs and absolute image URLs on both pages. A temporary deployment can instead use:

```sh
npm run build -- --site-url https://example.com/player/
```

Upload the built pages and `assets/` together. The public HTML and PNG must be accessible to social crawlers without authentication. A `file://` copy still plays offline, but cannot create a preview when shared. Platforms choose their own layouts and cache previous cards; local metadata validation does not verify their live caches.

The editable card artwork is `assets/social-preview.html`. To change it, edit that file, then run `python tools/render-social.py` (Playwright and Chrome required). The resulting PNG is checked in, so normal builds and playback do not need Python. After changing the card, replace the PNG on the host as well; if a platform retains the previous image, change the image filename in `site.json` and rebuild.

## Original projects and community

DizzyAGE and GS9 are created and copyrighted by Alexandru Simion

- [DizzyAGE](https://www.yolkfolk.com/dizzyage/) — the original adventure game engine, with [tools and source code](https://www.yolkfolk.com/dizzyage/download.html) and the [DizzyAGE manual](https://www.yolkfolk.com/dizzyage/books/dizzyage/page00_toc.html).
- [The Oliver Twins](https://www.olivertwins.com/) — Philip and Andrew Oliver, the creators of Dizzy.
- [GS9](https://www.simion.co.uk/gs9/) — Alexandru Simion's scripting language used by DizzyAGE.
- [Yolkfolk.com](https://yolkfolk.com/) — the Dizzy fansite, including the [fan-game archive](https://yolkfolk.com/fan-games.php) and [community forum](https://yolkfolk.com/live-forum.php).

## Credits and terms

DizzyAGE Web © 2026 [altsoph](https://altsoph.com/). Find altsoph on [Substack](https://altsoph.substack.com/), [LinkedIn](https://www.linkedin.com/in/altsoph/en) and [X](https://twitter.com/altsoph).

[DizzyAGE](https://www.yolkfolk.com/dizzyage/) was created by [Alexandru Simion](https://www.simion.co.uk/alex/) and [Cristina Simion](https://www.simion.co.uk/cristina/); Dizzy was created by [Philip and Andrew Oliver](https://www.olivertwins.com/), with the original games published by [Codemasters](https://www.ea.com/ea-studios/codemasters). See [Credits](credits.html) and [third-party notices](THIRD_PARTY.md) for sources, component licences and logo attribution. Alexandru Simion has explicitly permitted online publication of this JavaScript port and distribution of its runtime; see [PERMISSION.md](PERMISSION.md). The original project code is covered by [LICENSE.md](LICENSE.md): free, noncommercial use as a DizzyAGE game player, with source and attribution retained for redistributed modifications. It is source-available, not an unrestricted open-source engine. Third-party components retain their own terms; game assets and trademarks are not licensed by the project. Read those notices before redistributing it.
