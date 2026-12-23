# Third-party notices

Project repository: [github.com/altsoph/DizzyAGEWeb](https://github.com/altsoph/DizzyAGEWeb).

DizzyAGE Web browser player © 2026 [altsoph](https://altsoph.com/). This project credit does not replace the original component credits below.

The original project code is provided under the [DizzyAGE Web Noncommercial Player Licence](LICENSE.md). This is source-available software for free, noncommercial use as a DizzyAGE game player. Third-party components retain the separate licences below; the project licence does not replace them or cover original engine sources, logos or game assets.

## DizzyAGE and GS9

DizzyAGE and GS9 are created and copyrighted by Alexandru Simion

DizzyAGE was created by **Alexandru Simion and Cristina Simion**, as credited in the [official About page](https://www.yolkfolk.com/dizzyage/about.html) and the [DizzyAGE manual](https://www.yolkfolk.com/dizzyage/books/dizzyage/page01_about.html). GS9 was created by Alexandru Simion. Their websites are [Alexandru Simion](https://www.simion.co.uk/alex/), [Cristina Simion](https://www.simion.co.uk/cristina/) and [GS9](https://www.simion.co.uk/gs9/).

The JavaScript engine and GS9 implementation draw on the DizzyAGE 2.2 source and documentation. Screen geometry, scrolling, reflection, collision rasterization and configuration naming also follow the [official DizzyAGE 2.4 source](https://www.yolkfolk.com/dizzyage/download/dizzyage_src_v24.zip).

The [official download page](https://www.yolkfolk.com/dizzyage/download.html) makes the C/C++ source available and carries the notice: **© Alexandru Simion — 2010. All rights are reserved.** The [About page](https://www.yolkfolk.com/dizzyage/about.html) permits use of DizzyAGE and requires fan games to credit the original Dizzy authors. These public statements are retained as source notices, not interpreted here as a general permissive licence for redistribution or relicensing of the engine.

Alexandru Simion has separately permitted use of the original DizzyAGE code exclusively for ports that help DizzyAGE games reach other devices and platforms, free for everyone and without commercial aspects. This project follows that scope. This is permission for the port, not a blanket licence for commercial use, unrelated forks, individual games or their assets. In subsequent written correspondence, recorded on 23 December 2026, Alexandru explicitly permitted sharing this port's JavaScript source online, including on GitHub, and distributing its runtime. See [the permission record](PERMISSION.md). This does not grant a general licence for the original C/C++ sources or settle downstream licensing of all modified versions; bundled components retain their own terms. The separate terms on the [current GS9 website](https://www.simion.co.uk/gs9/) concern later releases and are not substituted for this permission.

## SoundTracker STC

STC playback uses browser adaptations of [stcengine 1.0.2](https://github.com/reverietracker/stcengine) and [stcformat 1.1.0](https://github.com/reverietracker/stcformat), by **Matt Westcott**, published under the [MIT licence](licenses/STC-MIT.txt). Sources are retained in `src/engine/vendor/stc-engine.js` and `stc-format.js`.

Changes: ES module exports; a bounded Uint8Array reader instead of Node Buffer; omitted editor/exporter code; handling of inclusive instrument loops, zero-length sustains, envelope retriggering, and note transposition. Instrument timing and register output were checked against [AYFly's STC player](https://github.com/l29ah/ayfly/blob/master/src/libayfly/players/STCPlay.h). AYFly is a validation reference and is not included in the player. STC scores run at 50 Hz with a 1,773,400 Hz AY clock through the Ayumi synthesis component below. MP3 decoding uses the browser's Web Audio implementation.

## Ayumi: AY-3-8910 and YM2149 synthesis

The chip synthesizer is **Ayumi**, by **Peter Sovietov**, using **Alexander Kovalenko**'s JavaScript port, under the [MIT licence](licenses/Ayumi-MIT.txt). The pinned JS source is [ayumi-js at 3a1fb912](https://github.com/alexanderk23/ayumi-js/tree/3a1fb9120cc2c5ef8f538af59b46701e4c2305bb); the independent C reference is [Ayumi at 07c08b48](https://github.com/true-grue/ayumi/tree/07c08b4874c359169e4a028edf73f046d8b763e2).

`src/engine/vendor/ayumi.js` retains the upstream implementation, adapted to an ES module, with zero noise period matching the C core and reusable FIR views. `src/engine/ayumi-mono.js` derives a mono execution path by omitting the unused right-channel interpolation and filter; the left output is checked against the C implementation. `tools/vendor-ayumi.py` pins and checks the upstream inputs; `src/engine/vendor/ayumi-source.json` records their hashes. No CPU emulation, WebAssembly or runtime download is involved.

The YM register adapter, format reader and buffer scheduling in `src/engine/ym.js` are new project code. Format fields follow [Arnaud Carré's published YM specification](https://www.lynn3686.com/ym3456_tidy.html). The original engine's interleaving and buffer-duration conventions are retained for compatibility; the ST-Sound synthesis and reader code are not included. Ayumi changes the waveform and filtering, so the former ST-Sound PCM equivalence claim does not apply to this release.

## Lhasa: LH5 decompression

`src/engine/lh5.js` is a JavaScript adaptation of **Lhasa**, by **Simon Howard**, under the [ISC licence](licenses/Lhasa-ISC.txt), pinned at [75ed8355](https://github.com/fragglet/lhasa/tree/75ed83559f23e9538e0045c62f53f77ab03d03d6). It uses the LH5 block decoder, prefix-tree construction, bit reader and the level-0 single-member LHA structure. The input file names and SHA-256 values are recorded in `src/engine/vendor/lhasa-source.json`.

The adapter works on byte arrays without filesystem extraction, bounds output to 64 MiB, and rejects truncated bitstreams and invalid trees. It preserves the player's tolerance of missing container checksum/CRC fields. The former ST-Sound/LzhLib implementation is not included.

## Earlier releases

Releases through **1.1.19** contained ST-Sound-derived YM/LH5 components under GPL-2.0-or-later. Those releases and their retained notices keep their original terms. Replacing the implementation in **1.1.20** does not relicense historical code. The comparison tools use independently licensed references; they are not browser runtime dependencies.

## Tracker music

MOD, IT, XM and S3M playback uses **libopenmpt 0.8.10**, by the OpenMPT project contributors, under BSD-3-Clause and the accompanying component terms. The [complete upstream notices](licenses/libopenmpt-NOTICE.txt) include the library and its bundled dependencies.

`src/engine/vendor/openmpt.js` adapts the JavaScript-only build from the [official release archive](https://lib.openmpt.org/files/libopenmpt/dev/libopenmpt-0.8.10%2Brelease.dev.js.tar.gz). `tools/vendor-openmpt.py` records the transformation and checksums. The adapter disables external file/network loading, supplies the worklet's missing metadata/clock helpers and scopes the JavaScript runtime locally. No native WebAssembly API or binary module is used. Music is mixed in an AudioWorklet; metadata inspection uses a temporary worker.

## Dizzy, the original games and the community

Dizzy was created by **Philip and Andrew Oliver, the Oliver Twins**. The original games were developed with and published by **Codemasters**, as credited by the [DizzyAGE manual](https://www.yolkfolk.com/dizzyage/books/dizzyage/page01_about.html). The [Oliver Twins' official website](https://www.olivertwins.com/) identifies Dizzy as a registered trademark of The Codemasters Software Company Limited. This player is independent and is not an official release of the Oliver Twins, Codemasters or the DizzyAGE authors.

[Yolkfolk.com](https://yolkfolk.com/) hosts the Dizzy community and the official DizzyAGE website. Individual game authors, artists, composers, translators and other contributors retain their credits and rights. The player distribution does not bundle game archives. Loading a game does not change its terms.

## Logos

The following original images were downloaded on **2026-12-05** for attribution and links to their respective websites. They are stored locally and are unmodified. Copyright and trademark rights remain with their respective owners; the logos are not covered by a new software licence. The [DizzyAGE support page](https://www.yolkfolk.com/dizzyage/support.html) also provides banners for links to the official website. No separate permissive image licence was stated for these particular files.

| Local file | Official source | Attribution | Dimensions | Bytes | SHA-256 |
| --- | --- | --- | --- | ---: | --- |
| `assets/credits/dizzyage.gif` | [DizzyAGE image](https://www.yolkfolk.com/dizzyage/common/dizzyage.gif) | DizzyAGE; Alexandru and Cristina Simion | 35 × 58 | 711 | `f30ef42a103286f26f3435f625feafeaff01eec94ca05981a10bd4a9f2fb0239` |
| `assets/credits/gs9.gif` | [GS9 image](https://www.yolkfolk.com/dizzyage/common/gs9.gif) | GS9; Alexandru Simion | 35 × 58 | 1,122 | `b997d81e518ed593c83029c4ffdf18e3ae7d32db54ed48fc0875df1afda939ae` |
| `assets/credits/oliver-twins.webp` | [Oliver Twins image](https://www.olivertwins.com/images/brand/oliver-twins-960.webp) | The Oliver Twins | 960 × 219 | 29,996 | `2f31d177178bbca0f75ca2612a18258303284479a4bab65a2ec17168d0c98a16` |
| `assets/credits/altsoph.ico` | [altsoph favicon](https://altsoph.com/theme/Skeleton/images/favicon.ico) | altsoph | 16 × 16 | 1,406 | `7ddf4b2e86aaddbff56b6adc4d347721a857999314c07f06c301244aa7175945` |

Machine-readable provenance is in [`assets/credits/sources.json`](assets/credits/sources.json). These images are attribution links, not an endorsement of this player.

The altsoph favicon also identifies the player in browser tabs. Author profile links come from [altsoph.com](https://altsoph.com/) and its [contacts page](https://altsoph.com/contacts/).

## Interface references

### Game-derived frame art and mascot references

The interface uses the red menu ribbon of [Dizzy X – Journey to Russia (DizzyAGE remake)](https://yolkfolk.com/game.php?slug=dizzy-x-journey-to-russia-dizzyage-remake), v1.01, by VK007. `assets/skin/dizzy-x-menu.png` and the retained timber reference `dizzy-x-wood.png` are decoded source tiles. `ribbon-frame.png` extracts the existing border; the unused `timber-frame.png` arranges corner and beam tiles into a CSS border image without recolouring them. Pixel coordinates, archive paths and checksums are recorded in `assets/skin/sources.json`. No permissive licence for these game graphics is claimed.

`assets/logos/companions.png`, `curled.png` and `tail.png` are compositions generated using the built-in OpenAI image tool on 2026-12-05 for altsoph. The supplied references were a Jabberwock sprite design and Dizzy's idle sprite from Fantasy World Dizzy (DizzyAGE remake), by Peter Teal. Input references are included under `assets/logos/references/`; exact prompts are in `assets/logos/prompts.json`. Existing character rights remain applicable. Generated artwork does not imply official endorsement or a new licence to the Dizzy character.

The interface was informed by [Unslop](https://github.com/heydamir/unslop), by Damir Sokolovsky (CC BY 4.0), and [the Taste Skill article at pimenov.ai](https://pimenov.ai/knowledge/taste-skill-anti-slop-frontend/). These are design references, not bundled runtime dependencies.

## Build tools

The build uses [esbuild](https://github.com/evanw/esbuild), by Evan Wallace, under the [MIT licence](licenses/esbuild-MIT.txt). It is a development dependency, not a browser runtime dependency. The version is recorded in `package-lock.json`. The MIT licence for esbuild does not apply to the player or to the components listed above.

Storage tests use [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB), by Jeremy Scheff, under the [Apache License 2.0](licenses/fake-indexeddb-Apache-2.0.txt). It is a development dependency and is not included in the browser bundle.
