# Compatibility with DizzyAGE 2.4

Audit date: 17 December 2026. Player release: 1.1.14.

The target is the behaviour of the original DizzyAGE 2.4 engine, so existing games do not need to depend on a new authoring API. This is a compatibility target, not a certification of every game. Manual testing has included Windows 11 / Chrome, macOS / Chrome and macOS / Safari. Mobile support is not claimed.

## Updates after the audit

- **1.1.18:** STC playback and MP3 sample loading, with continuation of saved audio state. Six Snow Queen STC tracks were compared against AYFly over 74,240 register frames. This validates those fixtures, not every STC file.
- **1.1.19:** a visible bug-report form, with reviewable technical details and email/copy/download options. No game or saved-state data is attached automatically. This change does not add engine APIs or change the save format.

The compatibility policy remains to implement the official 2.4 contract, record unsupported capabilities and test fixes against a reference where possible. Tests must cover API behaviour beyond the particular games that happened to expose a defect; existing startup and playthrough counts do not prove complete equivalence.

## Audio replacement in 1.1.20

Ayumi (MIT) replaces ST-Sound synthesis; a Lhasa adaptation (ISC) replaces the old LH5 decoder. The YM parser was rewritten from the published format specification. The official engine's interleaving convention, register-13 hold marker, 44,100 Hz output, 100 ms YM duration truncation and loop metadata remain unchanged. No game-update or persistence format change is involved. AY/YM waveforms, initial oscillator phase and filters differ from ST-Sound; sample-identical output with the old synthesizer is not claimed. A very short one-shot envelope can finish before the first tone phase, as confirmed against native Ayumi.

The native comparison covers both chip models, every envelope shape, noise and register masks at 1,000,000, 1,773,400 and 2,000,000 Hz. The six cases contain 169,344 samples. The JS mono path matched every native 16-bit sample on the tested host; regression fixtures allow one quantization unit across platforms. All 114 retained real YM files preserve decoded bytes, register streams, metadata and duration. All 80 compressed files also match Lhasa's C decoder, totaling 9,126,744 decoded bytes. These are audio compatibility checks, not full game playthroughs.

All 114 YM and six STC files were rendered to completion: 16,071.2 seconds of audio, all finite and non-silent, with no decode failure. Isolated offline Chrome checks exercised actual YM/STC/OGG/MP3 output, mute/unmute and a new portable-state roundtrip. Three old states, including Snow Queen and Pirate's Life, restored with identical runtime snapshots, loaded audio groups, track positions and volume settings before continuing. These checks do not replace a fresh Safari/device test. The complete repository suite contains 119 passing tests for this release.

Unsupported YM digidrums and Atari timer effects remain unsupported. The Ayumi path accepts chip clocks below 2,822,400 Hz at 44,100 Hz output; the retained corpus uses 1–2 MHz. Malformed/truncated compressed files can now fail earlier instead of reading fabricated padding.

## Reference

The [official 2.4 source archive](https://www.yolkfolk.com/dizzyage/download/dizzyage_src_v24.zip) has SHA-256 `f008d95bca52959c3652980f6e44c391868042de980036513a7c8c6f56268b57`. The [official development tools](https://www.yolkfolk.com/dizzyage/download/dizzyage.zip) include `history.txt`, identifying 2.4 as release 100427. See the [official history](https://www.yolkfolk.com/dizzyage/history.html).

The retained starting source identifies itself as **2.2**, not 2.1.1. It also contains host adaptations, so it is not an untouched upstream archive. The audit used source comparison, API inventory and executable regression cases; a complete native/browser replay of every game has not been performed.

## Changes after 2.2

| Original feature | Browser behaviour and evidence |
| --- | --- |
| Scrolling and neighbouring objects | Implemented. The extra restriction on the game's declared version has been removed. Camera offsets remain conditional on `G_VIEWPORTMODE`, as in 2.4. |
| `G_FULLMATERIALMAP` | Builds the 3×3 collision neighbourhood independently of camera mode and declared version. |
| `G_VIEWPORTFLIP` | Slot 21 is registered. Bit 1 reflects X; bit 2 reflects Y. World rendering reflects about the viewport; HUD/dialogues, physics and input coordinates are unchanged. Tests cover each axis, both axes, asymmetric margins, scrolling, shake and cached world replay. |
| Nonzero-frame blocking brushes | Collision rasterization clips to the complete animation strip, as in 2.4. Tests cover later frames, rotations, scaling and the native alpha threshold. |
| Custom EXE/PAK/INI basename | The loader uses matching names without executing EXEs. Disk INI settings override an archive copy. The chosen filename persists through bilingual packages, remembered games and portable states. Tests cover wrapped archives, loose files, standalone PAKs and ambiguous distributions. |
| Configuration settings | Video dimensions/scale, keyboard mappings, input enable switches, audio enable and FX/music volumes use the selected INI. Section/key names are case-insensitive; quoted values and native decimal/hex/octal integers are accepted. Browser keyboard aliases remain available. Native driver/fullscreen/vsync and joystick settings do not control the browser. |
| Custom screen dimensions | Implemented. The Dungeons fixture covers a 400×250 room, 400×296 framebuffer, HUD clipping, 65 FPS / 15 ms interval and checkpoint continuation. Dimensions outside browser limits are rejected. |
| `gs_systemtime`, `gs_systemdate` | Local wall-clock values, independently of simulation time. Rollover, optional time flag, old suspended calls and Log Cabin's clock interaction are tested. |
| Joystick APIs and reconnect/configuration | Outside current scope. `JoystickStatus` returns the neutral state; `JoystickAxe` remains unavailable. Keyboard testing does not establish controller compatibility. |
| Native stream cleanup | The DirectSound lifetime fix has no direct counterpart in Web Audio. Browser audio/worker tests exist; long-running cross-device stress coverage is incomplete. |
| Editor/tool changes | Outside the game player's scope. |

INI selection uses the unique matching EXE/PAK pair, then the ordinary package fallback. Without executable metadata, a matching PAK/INI basename, `dizzy.ini`, or a single root INI can identify the configuration. Ambiguous INIs produce an error instead of silently choosing another game's settings. A PAK distributed without its external INI cannot supply settings that are not in the file.

## Existing checkpoints

The session format and storage keys have not changed. Missing engine constants are restored without renumbering globals or functions. Existing typed script overrides remain intact. Collision pixels are derived data and are rebuilt using the corrected rasterizer; inventory, quest variables, player position and suspended scripts are not reset. This can reveal a surface that the earlier erroneous renderer omitted. Past script actions are not rerun retroactively.

Five existing user checkpoints were exported from isolated copies of browser storage. All five preserved player/game fields and function IDs on restoration, then completed 60 further updates without error. The source browser profiles were not modified. Private game data and user states are not included here.

## Other host differences

The official engine and its four registered GS libraries expose **174 unique native function names**. The player registers 173; 169 have binding implementations. Presence is not semantic equivalence, and neutral joystick reads are included in those counts.

`JoystickAxe` is missing. `getch`, `scanln`, `gs_launch` and `gs_messagebeep` are registered but unsupported. `gs_shell` offers HTTP(S) links rather than executing programs. Command-line and native message-box behaviour is adapted. Browser presentation follows animation callbacks, not a Windows graphics-driver/vsync setting. WASD/Space aliases are browser conveniences; the game's simulation timing remains separate.

Tracker music uses libopenmpt rather than native DizzyAGE's DUMB mixer; bit-identical output is not claimed. STC music and browser-decoded MP3 effects have been supported since 1.1.18. PT3 remains unsupported. The historical test totals below describe the 17 December audit, not the current release. ZIP64, protected PAKs, RAR files and custom Windows engine extensions are not supported by the ordinary loader.

Reproduce the inventory and source-derived probes:

```sh
node tools/audit-v24.mjs /path/to/extracted/source
npm test
```

The inventory is diagnostic, not a complete conformance test. Recorded output: [v24-probes-2026-12-17.json](compatibility/v24-probes-2026-12-17.json).

## Test evidence

- **96 distinct titles, 97 distributions:** historical startup reports compare original and localized runs after 420 timed updates. The extra distribution is Grogg Island's folder/PAK edition. These are not 96 completed playthroughs or a fresh whole-library replay of 1.1.14. The [coverage list](compatibility/startup-coverage-2026-12-17.json) records titles and hashes.
- **91 automated tests** in this repository cover selected runtime, audio, input, maps, archives, persistence and compatibility cases, including nine new 2.4 regressions.
- **11 supplementary geometry, collision and system-clock checks** cover shared-engine cases, including Dungeons and Log Cabin.
- **Chrome offline browser checks** cover game loading, input, language switching, map/workers, paused-state reload and portable-state continuation. They do not establish mobile support or every browser's behaviour.
- **25 completed games are reported by the player author**, separately from automation. A list is retained in [completed-games-2026-12-17.json](compatibility/completed-games-2026-12-17.json). These are manual reports, not recorded native/browser equivalence traces.
- An earlier audio audit examined **500 package variants** and 2,803 unique candidate files: 2,788 decoded, 12 unsupported, three companion files excluded. Package count includes language/version duplicates and is not a tested-game count.
- Earlier native-reference comparisons cover 2,160 standard-player updates (all 128 fields per update) and eight YM files / 19,329,030 PCM samples. They establish those fixtures only.

Remaining work includes broader native/browser scenario replay and long-running browser/device checks. Compatibility fixes are released with their tests and documented limits; game archives are not silently patched to make compatibility claims pass.
