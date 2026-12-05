# Media Hub for webOS TV 4.5

A media hub client that browses and plays from **your own** sources on an LG TV running
webOS TV 4.5 (webOS TV 4.x): Jellyfin/Emby, Plex, Xtream Codes, M3U playlists, Stremio-style
add-on catalogs, plus TMDB discovery and optional Trakt scrobbling.

Target engine: **Chromium 53.0.2785.34** (`WebAppManager`), the browser inside webOS TV 4.x.
Nothing from a modern web stack runs here, so this is a rewrite and not a port.

```
Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko)
Chrome/53.0.2785.34 Safari/537.36 WebAppManager
```

## Engine constraints (checked against LG's Chromium table)

| Feature | Lands in | Us here |
| --- | --- | --- |
| Native ES modules | Chrome 61 | no — plain `<script>` tags, one global namespace (`window.MH`) |
| `async` / `await` | Chrome 55 | no — ES2015 `Promise` with `.then` |
| CSS grid | Chrome 57 | no — flexbox only, `margin` instead of `gap` (Chrome 84) |
| Optional chaining / `??` | Chrome 80 | no |
| Object spread | Chrome 60 | no — `Object.assign` |
| `Object.entries` / `.values` | Chrome 54 | no |
| `String.padStart` | Chrome 57 | no |
| `Promise.prototype.finally` | Chrome 63 | no |
| `position: sticky` | Chrome 56 | no |

Writing is ES2015 (arrow functions, `const`/`let`, template literals, classes are fine) and is
kept to that. **No transpile step is included on purpose**: the source is written to run as-is
on Chromium 53, so what ships is what is read. If ES2017+ ever creeps in, add Babel to the CI
workflow rather than letting it ship broken.

CSS custom properties are supported in 53 but not used, to keep the stylesheet trivially portable.

## Status

Wave 1 of the build, in the order requested:

1. **Key probe and engine report** — done first, because everything else depends on it.
2. **Settings and source list in localStorage** — done.
3. **Jellyfin/Emby and Plex browse and play** — done.
4. **Xtream Codes and M3U live TV with EPG** — done, CORS relay included for panels that send
   no `Access-Control-Allow-Origin`.
5. **Add-on catalogs and TMDB discovery** — done (direct HTTP streams only).
6. **Trakt watch tracking** — device-code sign-in and scrobble on play/stop.

**Nothing here has been run on a TV.** The repository has no way to build or execute in the
editor; verification is the GitHub Actions workflow (`.github/workflows/build-ipk.yml`), which
runs `node --check` over every script, rasterises the icons and packages the `.ipk` with
`@webosose/ares-cli@2.4.0`. That proves the package builds and the JavaScript parses — it does
not prove the app runs on a set, that HLS/HEVC/Dolby Vision decode, or that a given panel's API
answers. The probe screen exists to settle exactly that: install it, open **Probe**, and the
report says what this particular TV decodes and what the remote sends.

## Screenshots

Rendered from this repository's own code by headless Chromium at 1920x1080 — the `screenshots`
workflow runs `tools/screenshots.js` and commits the result here — with no TV and no sources
connected, so these are the real first-run screens and not mock-ups. On the set the glass is
flatter than this: Chromium 53 has no `backdrop-filter` and no refraction. Only Probe reports what
a particular TV actually decodes.

|  |  |
| --- | --- |
| <img src="docs/screenshots/probe.png" width="520" alt="Probe screen"> | <img src="docs/screenshots/settings.png" width="520" alt="Settings screen"> |
| **Probe** — remote codes, decoder and MSE report | **Settings** — accent, card shape, font, sources |
| <img src="docs/screenshots/home.png" width="520" alt="Home screen"> | <img src="docs/screenshots/source-picker.png" width="520" alt="Add a source"> |
| **Home** — before any source is added | **Add a source** — Jellyfin, Plex, Xtream, M3U, add-on |
| <img src="docs/screenshots/source-form.png" width="520" alt="New Jellyfin source"> | <img src="docs/screenshots/search.png" width="520" alt="Search screen"> |
| **New source** — the form is built from the module's fields | **Search** — your own sources first, then TMDB |

## Install

Local build:

```sh
npm install -g @webosose/ares-cli@2.4.0
npm install -g ares-cli        # only if the above name resolves empty
mkdir -p stage && cp -r index.html appinfo.json css fonts js icons stage/
rsvg-convert -w 80  -h 80  icons/icon.svg      -o stage/icon.png
rsvg-convert -w 130 -h 130 icons/largeIcon.svg -o stage/largeIcon.png
ares-package stage -o dist     # dist/com.mediahub.webos_0.1.0_all.ipk
ares-install --device tv dist/com.mediahub.webos_0.1.0_all.ipk
ares-launch  --device tv com.mediahub.webos
```

Or download the `.ipk` straight from the rolling **Latest build** release — a plain package, no
zip and no GitHub sign-in:

<https://github.com/allyourlulz-ops/mediahub-webos-tv/releases/download/build-latest/mediahub-webos.ipk>

CI replaces that asset on every push to `main`, so the link always gives the newest build and the
filename never changes. Each commit's package is also attached to its run as the `ipk` artifact
(`ipk.zip`), if you want the file exactly as that commit produced it.

Installing needs the TV in **Developer Mode** (Developer Mode app, LG developer account;
the session expires and must be renewed), or another sideload route such as a rooted set or
`ares-install` over the same network. Developer Mode also gives `ares-inspect` for
`console.log` — worth using with the probe screen open.

## CORS, cookies, and what a packaged app can reach

A packaged webOS app runs from `file://`. Its origin is opaque (`null`), cookies are unusable,
and CORS still applies to every `XMLHttpRequest`. So credentials travel in the query string
(`api_key=`, `X-Plex-Token=`, Xtream `username`/`password`) — never in cookies, never in a
header that would need a preflight the server might not answer.

- **Jellyfin and Plex** send permissive CORS headers. These are the sources to try first.
- **Xtream panels, M3U hosts and XMLTV guides** frequently send nothing. For those, run the
  relay in [`relay/`](relay/worker.js) (a Cloudflare Worker, ~120 lines, free tier) and put its
  URL in Settings → Relay. The client tries direct first and only falls back through the relay
  when a request fails with status 0, so Plex and Jellyfin keep their direct path.
- A **hosted** app (an `https` `main` URL) gets a real origin, working cookies and no `file://`
  quirks. It was not chosen here: it needs a host the user controls, and webOS' own app
  lifecycle (`webOS.platformBack()`, app resume, `ares-launch`) is better behaved for a packaged
  build. The whole client is static, so packaging it under a real origin later is a one-line
  change in `appinfo.json` and a CORS header on the host.

## Credentials

Nothing secret is committed. The TMDB v3 key, Trakt client id/secret, server URLs, tokens and
panel logins are entered on the TV at runtime and stored in `localStorage`, which is the only
persistent store a packaged webOS app has. That is a real trust boundary: anyone with shell on
the TV reads them. Use read-only keys where a service offers them (TMDB), and revoke tokens you
no longer want.

## Legal

The app ships no movies, series, channels or streams. It connects the user's own authorised
sources only, and plays what those sources hand it. See [ATTRIBUTION.md](ATTRIBUTION.md).

## Layout

```
appinfo.json              webOS manifest (id, type "web", 1920x1080)
index.html                the whole document; plain script tags, ES2015 only
css/app.css               flexbox-only TV styling, 10-foot focus rings
js/core.js                util, storage (memory fallback), logging
js/net.js                 XHR wrapper: JSON/text, timeout, automatic relay fallback
js/data.js                settings + source list model
js/keys.js                remote key map, spatial focus manager
js/osk.js                 on-screen keyboard (arrows only, no text entry assumptions)
js/player.js              <video> playback, HLS/DASH mime selection, fallback URLs
js/sources/*.js           jellyfin, plex, xtream, m3u, epg, tmdb, addon, trakt
js/screens/*.js           probe, home, source form, browse, live, guide, discover, settings
js/app.js                 rail navigation, routes, back stack
icons/*.svg               sources; CI rasterises to icon.png (80) and largeIcon.png (130)
relay/worker.js           optional CORS relay the user hosts
tools/screenshots.js      headless render of the screens; the screenshots workflow commits them
docs/screenshots/*.png    those renders, shown above
```

## Look

The interface follows Apple's Liquid Glass language as a reference: translucent
panels that float over an ambient colour field, specular rims, capsule controls,
concentric 22px corners, and a lit accent ring on focus. Chromium 53 has no
`backdrop-filter` and no refraction, so the material is an approximation made of
layered gradients and inset highlights. It is not a true blur of the content
behind it. The styling is in the "Liquid Glass" section at the end of
[css/app.css](css/app.css).

## Remote

| Key | keyCode | Action |
| --- | --- | --- |
| Up/Down/Left/Right | 37–40 | spatial focus |
| OK | 13 | activate focused element |
| Back | 461 | up one screen; stops playback in the player |
| Red/Green/Yellow/Blue | 403–406 | context actions per screen (red = back, green = refresh) |
| Channel +/− | 33/34 | next/previous channel in Live TV, next/previous programme in the player |
| Play/Pause | 415 and 19 | toggle playback |
| Rewind/Fast-forward | 412/417 | seek ∓10 s (VOD only) |

`webOS.platformBack()` exists on 4.x and is only called on a second Back within
2.5 s on the first screen, so one stray press does not drop out of the app.
