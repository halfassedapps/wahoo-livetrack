# Changelog

## 0.9.1 - 2026-12-09
- Fix: after the graph was moved or resized, its lines could be drawn past the edge of the panel.

## 0.9.0 - 2026-12-09
- Open panels can be dragged by their top edge on a computer; double-click the grip to put one back.
- A dot on the map follows your pointer (or finger) along the graph.
- On a computer the "Graph" tab hides while the graph is open, and the graph now opens by default across the full
  width. Drag its top edge to resize it, or any edge or corner once moved.
- One double-arrow style for collapse and expand.
- Panel positions and sizes are remembered per ride; a new ride link starts with the defaults.

## 0.8.0 - 2026-12-09
- The stats box slides away to a "Stats" tab on the right edge; the graph to a "Graph" tab along the bottom, which is
  always there and keeps your series and zoom. The graph's close button is gone.
- On phones the two tabs sit side by side and one panel is open at a time.

## 0.7.0 - 2026-12-09
- Graphs: drag across to zoom in, with "Reset zoom" (or double-click). Time and distance labels get finer as you zoom,
  and average and max follow the zoomed stretch.
- The stretch being selected or zoomed is highlighted on the map; "Show on map" frames it.
- Optional smoothing for the power line, lighter the further you zoom in.

## 0.6.1 - 2026-12-08
- Bike icon beside the rider's name; hover or tap it for the full badge.
- Fix: on narrow phones the header could run under the map buttons.

## 0.6.0 - 2026-12-08
- Road-bike favicon and iPhone home-screen icon.
- "LiveTrack, powered by Half Assed Apps" badge on the landing page, with SVG and PNG copies for email.

## 0.5.2 - 2026-12-08
- Renamed "Other link" to "Enter new ride link".

## 0.5.1 - 2026-12-08
- Smaller rider marker with drawn bicycle and coffee cup icons, centred the same in every browser.
- Removed the "Show graphs" button; tap an outlined stat to open the graph.

## 0.5.0 - 2026-12-08
- Landing page explains that a link or the ID alone works, with examples.
- Graphs are easier to find: stats you can graph are outlined with a chart mark.
- The rider marker is a bicycle while riding and a coffee cup when paused or stopped for 3 minutes.

## 0.4.1 - 2026-12-07
- Fix: just after an update the viewer could hang on "Loading". Files are now stamped with the version, and a stalled start offers a tap-to-reload button.

## 0.4.0 - 2026-12-07
- Removed the "Fit all" button; it is now "Extent" in the Zoom menu (ride and route), replacing "Whole route".
- One combined graph: toggle speed, elevation, heart rate, power, cadence and temp on and off. With one selected the axis is numbered; with several, each line is scaled to its own range and values show above.
- With a planned route, the graph runs along route distance over its elevation profile, with a dot at your latest position.

## 0.3.0 - 2026-12-07
- Show the planned route's name under the rider's name.
- Tap Speed, Elevation, Heart rate, Power, Cadence or Temp for a graph of the ride so far.
- New Info tab: estimated finish, route climb, stopped time, grade, ELEMNT battery, GPS accuracy, turn cues.
- Heart rate and power graphs run along the planned route, over its elevation profile.
- Route progress follows your position on the route (and says when you're off it) instead of the odometer.
- "Moving time" is now "Ride time".
- Fix: a finished ride would have shown an empty map, and could flip from "Ended" to "Expired".
- A finished ride shows when it finished, and stops polling once Wahoo marks it no longer live.
- A finished ride keeps showing its planned route, if this browser saw it during the ride.
- Internal: split the code into data, model and UI modules; split the stylesheet; added a browser smoke test (including the live feed); ride lifecycle moved into its own session module.
- The Rider button is now a Zoom menu: rider, ride so far, 5 / 10 / 20 mile (or km) radius, whole route.

## 0.1.1 - 2026-12-07
- Fix: viewer crashed on load and never showed a ride.
- Fix: on phones the stats sheet covered the zoom and layer buttons.
- Fix: "Fit all" keeps the ride clear of the stats panel.
- Fix: map tile requests send the site origin as referrer (required by OSM).
- Fix: a failed planned-route load retries after 60 s.

## 0.1.0 - 2026-12-07
- First release: map with rider track, position, planned route; stats panel; follow toggle (off by default); live updates; units toggle; base map switcher.
