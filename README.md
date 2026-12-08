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
(`js/data/fit.js`).

This relies on Wahoo's undocumented internals and can break without notice.
Unofficial; not affiliated with Wahoo Fitness.

## Layout
| Path | Responsibility |
|---|---|
| `js/app.js` | Entry point; builds the screen and connects it to a session |
| `js/session.js` | One link's lifecycle: load, live feed, polling, route choice, expiry. No DOM |
| `js/data/` | `wahoo.js` (everything Wahoo-specific) and `fit.js` (decoder) |
| `js/model/` | Ride figures, route geometry, workout states. No DOM |
| `js/ui/` | One module per screen component |
| `js/format.js`, `js/prefs.js`, `js/dom.js` | Units, saved settings, DOM helpers |
| `css/` | One stylesheet per component |

Dependencies point one way: `ui` and `model` never fetch, and only `data/wahoo.js`
knows Wahoo's URLs and payload shape. To add a figure to the panel, add a line to
`js/ui/tiles.js`; to make it graphable, add one to `GRAPHS` in `js/ui/graphs.js`.

## Brand images
In `icons/`, all built from `favicon.svg` by `python3 tools/brand.py`:

| File | Use |
|---|---|
| `favicon.svg` | The bike, as vector |
| `livetrack-bike.png` | The bike, 256 px, for email |
| `powered-by.svg` / `powered-by.png` | "LiveTrack, powered by Half Assed Apps" badge (PNG is 640 x 160; show it at 320 x 80) |

Email clients such as Gmail and Outlook don't show SVG, so use the PNGs there.

## Run and test
No build step, but after changing `VERSION` or adding a file run `python3 tools/stamp.py`
(the smoke test fails if you forget). `python3 -m http.server`, then open `http://localhost:8000/?t=<token>`.

The smoke test drives the page in Chrome against a made-up ride (no real link needed):

    pip install playwright
    python3 tests/smoke.py

## Versioning
Semantic versions: patch = fix, minor = feature, major = overhaul. Version lives in
`js/app.js` (`VERSION`) and `CHANGELOG.md`.
