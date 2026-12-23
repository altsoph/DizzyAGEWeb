# Static hosting

[Project repository](https://github.com/altsoph/DizzyAGEWeb)

Upload the files listed below from this checkout to the hosting directory, preserving the folders. The checked-in `index.html` is already built; it must be at that directory's root. No build step, Node.js, Python or backend is needed on the host. Packaged versions are also available under [Releases](https://github.com/altsoph/DizzyAGEWeb/releases); a release ZIP contains the code from its release tag, which may be older than the main branch.

This is the complete list of 36 hosting files:

```text
LICENSE.md
PERMISSION.md
THIRD_PARTY.md
assets/appearance.css
assets/credits/altsoph.ico
assets/credits/dizzyage.gif
assets/credits/gs9.gif
assets/credits/oliver-twins.webp
assets/credits/sources.json
assets/logos/companions.png
assets/logos/curled.png
assets/logos/prompts.json
assets/logos/references/dizzy.png
assets/logos/references/jabberwock.png
assets/logos/tail.png
assets/skin/dizzy-x-menu.png
assets/skin/dizzy-x-wood.png
assets/skin/dizzy.png
assets/skin/ribbon-frame.png
assets/skin/sources.json
assets/skin/timber-frame.png
assets/social-preview-credits.png
assets/social-preview-github.png
assets/social-preview-tail.png
assets/social-preview.html
assets/social-preview.png
assets/style.css
credits.html
index.html
licenses/Ayumi-MIT.txt
licenses/Lhasa-ISC.txt
licenses/STC-MIT.txt
licenses/STC-SOURCES.json
licenses/esbuild-MIT.txt
licenses/fake-indexeddb-Apache-2.0.txt
licenses/libopenmpt-NOTICE.txt
```

No game archives are included. Games can be opened from local ZIP/PAK files.

Social metadata currently uses `https://altsoph.com/pp/dizzyageweb/`. To change that address, update `site.json` and rebuild before packaging. The player can also be opened locally without hosting.

## Moving from the old URL

Upload the 36 files above to `/pp/dizzyageweb/` first and check the new page. Then put `deploy/legacy-redirect/index.html` at `/pp/dizzynewage/index.html`. This redirect file belongs at the **old** address, not inside the new player's 36-file upload. It preserves query strings and fragments when JavaScript is enabled.

The saved-session and native-save database names are unchanged. Both HTTPS paths share the `https://altsoph.com` origin, so moving between them in the same browser profile preserves their IndexedDB and localStorage data. A different hostname, protocol, browser profile or `file:` location does not have that guarantee.

If the host supports redirect rules, an HTTP 301/308 for the old page is preferable. The supplied HTML redirect does not configure the server or redirect every old asset URL. Keep old assets available until external links have been migrated. Uploading the new folder and installing the redirect are deployment steps; a GitHub push alone does not perform them.
