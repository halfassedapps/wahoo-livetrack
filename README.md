# LiveTrack Viewer

A better viewer for Wahoo ELEMNT LiveTrack links. Static site, no backend.

Open `https://halfassedapps.github.io/wahoo-livetrack/?t=<token>` or paste the full
`https://www.wahooligan.com/users/live/<token>` link on the landing page.

- Map never moves on its own. Turn on **Follow** to keep the rider in view; dragging the map turns it off.
- Rider track, current position, planned route (with progress), and live stats.
- Live updates via Wahoo's own push feed, with a 30 s page re-fetch as fallback.
- Streets / Topo / Satellite base maps. Imperial or metric.

## How it works
Wahoo's LiveTrack page embeds the ride as gzipped FIT chunks (`window.livetrack_fit`)
and pushes new chunks over a Faye channel at `mb.wahooligan.com`. Both allow
cross-origin requests, so this page reads them directly and decodes FIT in the browser
(`js/fit.js`).

This relies on Wahoo's undocumented internals and can break without notice.
Unofficial; not affiliated with Wahoo Fitness.

## Versioning
Semantic versions: patch = fix, minor = feature, major = overhaul. Version lives in
`js/app.js` (`VERSION`) and `CHANGELOG.md`.
