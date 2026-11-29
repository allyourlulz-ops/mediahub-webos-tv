# Attribution

## ARVIO

This client is a rewrite for webOS TV 4.5, written from scratch in ES2015 and flexbox because
Chromium 53 cannot run the original.

- Upstream reference: **ARVIO**, https://github.com/ProdigyV21/ARVIO — Apache License 2.0.
- Its Android app is Kotlin, Jetpack Compose and Media3; its web app is Next.js 15, React 19
  and TypeScript with API routes. Neither can execute in the TV's browser (no ES modules, no
  `async`/`await`, no CSS grid, no API routes; Media3 is Android-only). ARVIO is therefore used
  as a **reference for screens, behaviour and data handling only**, not as a source of code.
- No ARVIO source file is copied into this repository. Where a screen's behaviour or a data
  flow is modelled on ARVIO, the notice belongs here and in the file header. If code is ever
  adapted from ARVIO, that file must carry:

  ```
  Portions derived from ARVIO (https://github.com/ProdigyV21/ARVIO),
  Copyright the ARVIO authors, licensed under the Apache License, Version 2.0.
  See http://www.apache.org/licenses/LICENSE-2.0
  ```

## Third-party services

The client speaks the public APIs of Jellyfin/Emby, Plex, Xtream Codes panels, XMLTV, TMDB,
Stremio-style add-ons and Trakt. No SDK or vendor code is vendored; only HTTP is used. Each
service's own terms govern its data.

## Icons and look

The icons in `icons/` are original SVG drawn for this project. The amber-and-slate interface
owes nothing to ARVIO's Compose theme beyond a dark 10-foot layout, which is common to television
apps.

## Legal

This application ships no movies, series, channels or streams. It connects the user's own
authorised sources only.
