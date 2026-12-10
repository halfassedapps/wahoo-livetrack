// The Leaflet map. It never moves on its own unless Follow is on.
import { isPhone } from '../dom.js';
import { prefs } from '../prefs.js';
import { BIKE, COFFEE } from './rider-icons.js';

const OSM = '&copy; OpenStreetMap contributors';
const BASE_LAYERS = {
  Streets: ['https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', 19, OSM],
  Topo: ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', 17, `${OSM}, SRTM | &copy; OpenTopoMap (CC-BY-SA)`],
  Satellite: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 19, 'Imagery &copy; Esri'],
};

const icon = (className, size, content = '') =>
  L.divIcon({ className: '', html: `<div class="${className}">${content}</div>`, iconSize: [size, size] });

// Rider marker for each activity.
const RIDER_ICONS = {
  riding: () => icon('rider riding', 28, BIKE),
  resting: () => icon('rider resting', 28, COFFEE),
  off: () => icon('rider-dot', 18),
};

// A panel that has been put away covers nothing.
const shown = (panel) => (panel.classList.contains('docked') ? { offsetWidth: 0, offsetHeight: 0 } : panel);

// `panel` is the element overlaying the map, which fitted views stay clear of.
// `coveredBottom()` is how much of the map's foot the graph hides.
export function createRideMap({ container, panel, coveredBottom, onFollowChange }) {
  const map = L.map(container, { zoomControl: false, preferCanvas: true, zoomSnap: 0.25 }).setView([39.5, -98.35], 4);
  addControls(map);

  const routeLine = L.polyline([], { color: '#2f6bff', weight: 5, opacity: 0.55 }).addTo(map);
  const trackLine = L.polyline([], { color: '#ff4f2e', weight: 4, opacity: 0.95 }).addTo(map);
  // The stretch picked on the graph: yellow on a dark edge, readable on any base map.
  const selection = [{ color: '#111', weight: 10 }, { color: '#ffd400', weight: 5 }]
    .map((style) => L.polyline([], { ...style, opacity: 1, interactive: false }).addTo(map));
  // Follows the pointer along the graph.
  const pointer = L.marker([0, 0], { icon: icon('scrub-dot', 18), interactive: false, zIndexOffset: 1100 });
  let rider = null;
  let riderLooks = null;
  let pins = [];
  let follow = false;

  function setFollow(on) {
    follow = on;
    if (on && rider) map.panTo(rider.getLatLng());
    onFollowChange(on);
  }

  function fit(bounds) {
    if (!bounds.isValid()) return;
    // Never reserve so much that there's nothing left to fit into.
    const covered = Math.min(coveredBottom(), map.getSize().y * 0.6);
    map.fitBounds(bounds, {
      paddingTopLeft: [40, 60],
      // A panel dragged out of its corner could be anywhere, so no room is kept for it.
      paddingBottomRight: isPhone() ? [40, (covered || shown(panel).offsetHeight + 50) + 20]
        : [panel.classList.contains('moved') ? 40 : shown(panel).offsetWidth + 40, covered + 40],
      maxZoom: 16,
    });
  }

  const fitLine = (line) => { if (line.getLatLngs().length) fit(line.getBounds()); };

  // Any manual pan turns Follow off.
  map.on('dragstart', () => setFollow(false));

  return {
    setTrack(coords) {
      trackLine.setLatLngs(coords);
    },

    setRoute(coords) {
      routeLine.setLatLngs(coords);
      pins.forEach((p) => p.remove());
      pins = !coords.length ? [] : [['start', coords[0]], ['finish', coords[coords.length - 1]]]
        .map(([kind, at]) => L.marker(at, { icon: icon(`pin ${kind}`, 14), interactive: false }).addTo(map));
    },

    setRider(latlng, activity) {
      if (!latlng) { rider?.remove(); rider = null; riderLooks = null; return; }
      rider ??= L.marker(latlng, { zIndexOffset: 1000, icon: RIDER_ICONS.off() }).addTo(map);
      rider.setLatLng(latlng);
      // Swapping the icon rebuilds it, so only do that when the activity changes.
      if (activity !== riderLooks) { riderLooks = activity; rider.setIcon(RIDER_ICONS[activity]()); }
      if (follow) map.panTo(latlng, { animate: true });
    },

    setPointer(latlng) {
      if (latlng) pointer.setLatLng(latlng).addTo(map);
      else pointer.remove();
    },

    setHighlight(coords) {
      selection.forEach((line) => line.setLatLngs(coords));
    },
    // Asked for by the viewer, so Follow must not pull the map straight back.
    showStretch(coords) {
      setFollow(false);
      fit(L.latLngBounds(coords));
    },

    setFollow,
    toggleFollow: () => setFollow(!follow),
    hasRider: () => !!rider,
    hasRoute: () => routeLine.getLatLngs().length > 0,
    setView: (latlng, zoom) => map.setView(latlng, zoom),
    fitAll() {
      const b = L.latLngBounds([]);
      for (const line of [trackLine, routeLine]) if (line.getLatLngs().length) b.extend(line.getBounds());
      fit(b);
    },
    fitRide: () => fitLine(trackLine),
    zoomToRider: () => { if (rider) map.setView(rider.getLatLng(), 16); },
    fitRadius: (metres) => { if (rider) fit(rider.getLatLng().toBounds(2 * metres)); },
  };
}

function addControls(map) {
  // On phones the stats sheet owns the bottom, so map controls go top right.
  const position = isPhone() ? 'topright' : 'bottomleft';
  L.control.zoom({ position }).addTo(map);
  // OSM requires a Referer. Send the origin only, never the ?t= token.
  const layers = Object.fromEntries(Object.entries(BASE_LAYERS).map(([name, [url, maxZoom, attribution]]) =>
    [name, L.tileLayer(url, { maxZoom, attribution, referrerPolicy: 'origin' })]));
  (layers[prefs.layer] || layers.Streets).addTo(map);
  L.control.layers(layers, null, { position }).addTo(map);
  map.on('baselayerchange', (e) => { prefs.layer = e.name; });
}
