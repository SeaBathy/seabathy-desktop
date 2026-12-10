// Australian fishing layers, as on the phone (map/FishingLayers.kt), each on its own switch, with
// details when a feature is clicked and a credit while it is shown:
//
// - Shipwrecks (data/wrecks.geojson): the national database (AUCHD) with the WA Museum's and SA
//   DEW's own records merged in.
// - Artificial reefs (Queensland, Gold Coast) and Queensland Shark Control Program gear
//   (data/sites.geojson).
// - Fishing closures and management areas (GBRMPA, Queensland Fish Habitat Areas, WA DPIRD
//   orders; data/closures.geojson).
// - NSW seabed reefs, fetched for the area on the chart and kept for offline (nswReefs.js).
//
// The files are the phone app's, built by its tools/fishing_layers. These are guides: the details
// say what each thing is and to check the rules. This map has no fonts, so names are small images
// (see marineZones.js).

import WRECKS from '../data/wrecks.geojson';
import SITES from '../data/sites.geojson';
import CLOSURES from '../data/closures.geojson';
import { prefs } from '../core.js';
import { OVERLAY_ANCHOR } from './style.js';
import { NswReefs, MIN_ZOOM as NSW_MIN_ZOOM } from './nswReefs.js';
import { closeMapInfo } from '../ui/mapInfo.js';

export const WRECKS_CREDIT = 'Shipwrecks: Australasian Underwater Cultural Heritage Database, © Commonwealth of Australia (DCCEEW), CC BY 3.0 AU, via Seamap Australia; WA Museum, SA DEW (CC BY 4.0)';
export const REEFS_CREDIT = 'Artificial reefs: © State of Queensland (CC BY 4.0); City of Gold Coast (CC BY 3.0 AU)';
export const SHARK_CREDIT = 'Shark control gear: © State of Queensland, Shark Control Program (CC BY 4.0)';
/** When the closures were taken from the government data: change it whenever closures.geojson is rebuilt. */
const CLOSURES_DATE = 'November 2026';
export const CLOSURES_CREDIT = `Fishing closures (as of ${CLOSURES_DATE}): GBRMPA (CC BY 4.0); © State of Queensland (CC BY 4.0); WA DPIRD (CC BY 4.0)`;
export const NSW_REEF_CREDIT = 'NSW seabed reef extent 2023: © State of NSW (DCCEEW), CC BY 4.0';

/** Each switch: its setting, its name and what it says when off. */
export const FISHING_LAYERS = [
  { id: 'wrecks', label: 'Shipwrecks', detail: 'Over 5,600 around Australia; many positions are rough', credit: WRECKS_CREDIT },
  { id: 'reefs', label: 'Artificial reefs', detail: 'Queensland and the Gold Coast', credit: REEFS_CREDIT },
  { id: 'sharkGear', label: 'Shark control gear', detail: 'Queensland nets and drumlines, to keep clear of', credit: SHARK_CREDIT },
  { id: 'closures', label: 'Fishing closures', detail: 'Great Barrier Reef, Queensland fish habitats, WA orders', credit: CLOSURES_CREDIT },
  { id: 'nswReefs', label: 'NSW rocky reefs', detail: 'Outlines of the area on the chart, kept for offline', credit: NSW_REEF_CREDIT }
];

const CLOSED = '#EF4444';
const LIMITS = '#F97316';
const ANCHORING = '#A855F7';
const HABITAT = '#38BDF8';
const WRECK = '#B45309';
const REEF = '#64748B';
const SHARK = '#EA580C';
const NSW_REEF = '#E0B35A';
/** A click this near a mark counts. */
const CLICK_PX = 11;
const EMPTY = { type: 'FeatureCollection', features: [] };
const zoomed = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];

/** A small square with a white edge, in the boat ramp icon's size and shape. */
function squareIcon(colour, draw) {
  const s = 2;
  const c = document.createElement('canvas');
  c.width = 22 * s;
  c.height = 22 * s;
  const g = c.getContext('2d');
  g.scale(s, s);
  g.fillStyle = colour;
  g.strokeStyle = '#fff';
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(1, 1, 20, 20, 4);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff';
  draw(g);
  return g.getImageData(0, 0, c.width, c.height);
}

/** The chart's wreck sign: a hull with three masts. */
const wreckIcon = () => squareIcon(WRECK, (g) => {
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(5, 12);
  g.lineTo(17, 12);
  for (const x of [8, 11, 14]) {
    g.moveTo(x, 8.5);
    g.lineTo(x, 15.5);
  }
  g.stroke();
});
/** Three blocks stacked, as reef modules are laid. */
const reefIcon = () => squareIcon(REEF, (g) => {
  g.fillRect(6, 12, 4.5, 4.5);
  g.fillRect(11.5, 12, 4.5, 4.5);
  g.fillRect(8.75, 6.5, 4.5, 4.5);
});

// ---------------------------------------------------------------- what a click shows

const text = (v) => {
  const t = v === undefined || v === null ? '' : String(v).trim();
  return t && t !== 'null' ? t : null;
};
const CHECK_RULES = 'A guide only, not the law: check the current rules before you fish or anchor here.';

/** How far out a wreck's position may be, from how its record says it was found; null when it was fixed on the wreck itself. */
export function positionWarning(code) {
  switch (code) {
    case 'f': case 'g': case 'ae': return null;
    case 'p1': return 'Its position may be out by 10 km or more.';
    case 'p2': return 'Its position may be out by about 1 km.';
    case 'p3': return 'Its position may be out by 100 m or more.';
    case 'nf': return 'It has never been found: this is only where it was reported lost.';
    case 'ch': return 'Its position is from an old chart and may be out.';
    default: return 'Its position may be out.';
  }
}

/** The web page with the wreck's history: the WA Museum's record for its wrecks, else the national database's; null for neither. */
export function historyUrl(p) {
  if (p.w > 0) return `https://museum.wa.gov.au/maritime-archaeology-db/wrecks/id-${Math.trunc(p.w)}/`;
  if (p.k > 0) return `https://www.environment.gov.au/shipwreck/public/wreck/wreck.do?key=${Math.trunc(p.k)}`;
  return null;
}

/** "20 m", or "12 to 18 m". */
export function depthText(from, to) {
  const metres = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const lo = from > 0 ? from : null;
  const hi = to > 0 ? to : null;
  if (hi === null) return lo === null ? null : `${metres(lo)} m`;
  return lo === null || lo === hi ? `${metres(hi)} m` : `${metres(lo)} to ${metres(hi)} m`;
}

function wreckInfo(p) {
  const aircraft = 'air' in p;
  const depth = depthText(p.d0, p.d1);
  const url = historyUrl(p);
  return {
    badge: aircraft ? 'Aircraft wreck' : 'Shipwreck', colour: WRECK,
    title: text(p.n) || (aircraft ? 'Unnamed aircraft' : 'Unnamed wreck'),
    subtitle: [p.y ? `Lost ${Math.trunc(p.y)}` : null, text(p.t)].filter(Boolean).join(' · '),
    lines: [
      depth && `Seabed depth: ${depth}`,
      ["Hazard: the depth over it isn't known, and it may lie close to the surface.", positionWarning(p.a), "Don't disturb it or take anything: many wrecks are protected by law."].filter(Boolean).join(' ')
    ],
    link: url && { label: 'History', url }, fine: WRECKS_CREDIT
  };
}

const reefInfo = (p) => ({
  badge: 'Artificial reef', colour: REEF, title: text(p.n) || 'Artificial reef', subtitle: text(p.l),
  lines: [
    p.ha ? `Size: ${Math.trunc(p.ha)} ha` : null, p.yb ? `Built: ${Math.trunc(p.yb)}` : null,
    p.src === 'G' ? 'Built to protect the beach, from big sand-filled bags. Also a fishing and dive spot.'
      : 'Built for recreational fishing. Special rules limit some activities here: check the current rules before you fish.'
  ],
  fine: REEFS_CREDIT
});

const sharkInfo = (p) => ({
  badge: 'Shark control', colour: SHARK, title: text(p.n) || (p.k === 'net' ? 'Shark net' : 'Drumline'),
  subtitle: [...new Set([text(p.b), text(p.ar)].filter(Boolean))].join(' · '),
  lines: ["Queensland Shark Control Program gear. Keep clear and don't touch it: interfering with shark control gear is against the law.",
    'Positions as published in April 2024. Gear is moved and changed, so it may not be exactly here.'],
  fine: SHARK_CREDIT
});

const closureBadge = (kind) => (kind === 'closed' ? ['Closed area', CLOSED] : kind === 'anchoring' ? ['No anchoring', ANCHORING] : kind === 'habitat' ? ['Fish habitat', HABITAT] : ['Fishing limits', LIMITS]);
const CLOSURE_PLACES = { GBRMPA: 'Great Barrier Reef Marine Park', Qld: 'Queensland', WA: 'Western Australia' };

function closureInfo(p) {
  const [badge, colour] = closureBadge(p.k);
  return {
    badge, colour, title: text(p.n) || badge, subtitle: CLOSURE_PLACES[p.src] || null,
    lines: [text(p.w) && `Rules: ${text(p.w)}`, text(p.o) && `${p.src === 'Qld' ? 'Reference' : 'Under'}: ${text(p.o)}`, CHECK_RULES],
    fine: CLOSURES_CREDIT
  };
}

const NSW_REEF_INFO = {
  badge: 'Reef', colour: NSW_REEF, title: 'Rocky reef', subtitle: 'NSW seabed reef extent 2023',
  lines: ['Mapped from marine lidar, multibeam sonar and aerial photos. A guide only: reef can reach further than the outline shows.'],
  fine: NSW_REEF_CREDIT
};

// ---------------------------------------------------------------- on the chart

const key = (id) => `fishing_${id}`;
const LAYERS = {
  wrecks: ['fishing-wrecks', 'fishing-wrecks-name'],
  reefs: ['fishing-reef-area-fill', 'fishing-reef-area-line', 'fishing-reefs', 'fishing-reefs-name'],
  sharkGear: ['fishing-shark-nets', 'fishing-shark-gear'],
  closures: ['fishing-closures-fill', 'fishing-closures-line', 'fishing-closures-label'],
  nswReefs: ['fishing-nswreef-fill', 'fishing-nswreef-line']
};

export class FishingLayers {
  constructor(map) {
    this.map = map;
    this.on = Object.fromEntries(FISHING_LAYERS.map(({ id }) => [id, prefs.getBoolean(key(id), false)]));
    this.given = new Set();
    this.nsw = new NswReefs(map, (data) => map.getSource('fishing-nswreef-src')?.setData(data));
    this.nsw.setOn(this.on.nswReefs);
  }

  get anyShown() {
    return Object.values(this.on).some(Boolean);
  }

  credits() {
    return FISHING_LAYERS.filter(({ id }) => this.on[id]).map(({ credit }) => credit);
  }

  set(id, value) {
    this.on[id] = value;
    prefs.put(key(id), value);
    if (id === 'nswReefs') this.nsw.setOn(value);
    if (!value) closeMapInfo();
    this.apply();
  }

  onConnectivityRestored() {
    this.nsw.online();
  }

  /** The areas: just above the user's own layers, under the marine park zones. Sources start empty; [apply] fills those on show. */
  installAreas() {
    const map = this.map;
    if (map.getSource('fishing-wrecks-src')) return;
    this.given.clear();
    for (const id of ['wrecks', 'sites', 'closures']) map.addSource(`fishing-${id}-src`, { type: 'geojson', data: EMPTY });
    map.addSource('fishing-nswreef-src', { type: 'geojson', data: this.nsw.data });
    const k = ['get', 'k'];
    const colour = ['match', k, 'closed', CLOSED, 'anchoring', ANCHORING, 'habitat', HABITAT, LIMITS];
    map.addLayer({ id: 'fishing-nswreef-fill', type: 'fill', source: 'fishing-nswreef-src', minzoom: 9.5, paint: { 'fill-color': NSW_REEF, 'fill-opacity': 0.3 } });
    map.addLayer({ id: 'fishing-nswreef-line', type: 'line', source: 'fishing-nswreef-src', minzoom: 10, paint: { 'line-color': '#F4CF7A', 'line-opacity': 0.9, 'line-width': zoomed(10, 0.5, 15, 1.4) } });
    map.addLayer({ id: 'fishing-closures-fill', type: 'fill', source: 'fishing-closures-src', paint: { 'fill-color': colour, 'fill-opacity': ['match', k, 'habitat', 0.1, 0.16] } });
    // Dashed, so a closure reads apart from the marine park zones' solid edges.
    map.addLayer({ id: 'fishing-closures-line', type: 'line', source: 'fishing-closures-src', paint: { 'line-color': colour, 'line-opacity': 0.9, 'line-dasharray': [3, 2], 'line-width': zoomed(6, 0.8, 12, 1.8) } });
    const area = ['==', k, 'reef_area'];
    map.addLayer({ id: 'fishing-reef-area-fill', type: 'fill', source: 'fishing-sites-src', minzoom: 10, filter: area, paint: { 'fill-color': REEF, 'fill-opacity': 0.25 } });
    map.addLayer({ id: 'fishing-reef-area-line', type: 'line', source: 'fishing-sites-src', minzoom: 10, filter: area, paint: { 'line-color': '#CBD5E1', 'line-width': 1.2 } });
  }

  /** The points: on top of the chart's marks, names and ramps, always drawn, so none comes and goes as it zooms. */
  installPoints() {
    const map = this.map;
    if (map.getLayer('fishing-wrecks')) return;
    if (!map.hasImage('fishing-wreck-icon')) map.addImage('fishing-wreck-icon', wreckIcon(), { pixelRatio: 2 });
    if (!map.hasImage('fishing-reef-icon')) map.addImage('fishing-reef-icon', reefIcon(), { pixelRatio: 2 });
    const k = ['get', 'k'];
    const always = { 'icon-allow-overlap': true, 'icon-ignore-placement': true };
    const name = (colour, below) => ({ 'icon-image': ['concat', `txt:${colour}~`, ['get', 'n']], 'icon-anchor': 'top', 'icon-offset': [0, below] });
    map.addLayer({
      id: 'fishing-closures-label', type: 'symbol', source: 'fishing-closures-src', minzoom: 10,
      layout: { 'icon-image': ['concat', 'txt:', ['match', k, 'closed', '#FECACA', 'anchoring', '#E9D5FF', 'habitat', '#BAE6FD', '#FED7AA'], '~', ['get', 'n']] }
    });
    map.addLayer({
      id: 'fishing-shark-nets', type: 'line', source: 'fishing-sites-src', minzoom: 9, filter: ['all', ['==', k, 'net'], ['==', ['geometry-type'], 'LineString']],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': SHARK, 'line-width': zoomed(9, 2, 15, 4) }
    });
    map.addLayer({
      id: 'fishing-shark-gear', type: 'circle', source: 'fishing-sites-src', minzoom: 9, filter: ['all', ['in', k, ['literal', ['drum', 'net']]], ['==', ['geometry-type'], 'Point']],
      paint: { 'circle-color': SHARK, 'circle-radius': zoomed(9, 2.5, 15, 5), 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 }
    });
    const reef = ['==', k, 'reef'];
    map.addLayer({ id: 'fishing-reefs-name', type: 'symbol', source: 'fishing-sites-src', minzoom: 10, filter: reef, layout: name('#E2E8F0', 11) });
    map.addLayer({ id: 'fishing-reefs', type: 'symbol', source: 'fishing-sites-src', minzoom: 7, filter: reef, layout: { 'icon-image': 'fishing-reef-icon', 'icon-size': zoomed(7, 0.55, 13, 0.95), ...always } });
    map.addLayer({ id: 'fishing-wrecks-name', type: 'symbol', source: 'fishing-wrecks-src', minzoom: 12, filter: ['has', 'n'], layout: name('#FCD9A8', 10) });
    const a = ['get', 'a'];
    map.addLayer({
      id: 'fishing-wrecks', type: 'symbol', source: 'fishing-wrecks-src', minzoom: 7,
      // Rough positions are faded, and drawn under better ones where they crowd.
      layout: { 'icon-image': 'fishing-wreck-icon', 'icon-size': zoomed(7, 0.45, 12, 0.8, 16, 1), ...always, 'symbol-sort-key': ['match', a, ['p1', 'nf'], 0, ['ae', 'ch', 'p3'], 2, ['f', 'g'], 3, 1] },
      paint: { 'icon-opacity': ['match', a, 'p1', 0.5, 'nf', 0.55, 1] }
    });
    this.apply();
  }

  /** Shows each layer as switched, giving a source its data the first time it is needed. */
  apply() {
    const map = this.map;
    const fill = (id, data, wanted) => {
      const source = map.getSource(`fishing-${id}-src`);
      if (!wanted || !source || this.given.has(id)) return;
      source.setData(data);
      this.given.add(id);
    };
    fill('wrecks', WRECKS, this.on.wrecks);
    fill('sites', SITES, this.on.reefs || this.on.sharkGear);
    fill('closures', CLOSURES, this.on.closures);
    for (const [id, layers] of Object.entries(LAYERS)) {
      for (const layer of layers) if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', this.on[id] ? 'visible' : 'none');
    }
  }

  // A click is asked in this order: these points, then the marine park zones' ramps and zones, then
  // these areas, so a fishing area never hides a no-take zone or a ramp.

  nearest(p, layers) {
    const box = [[p.x - CLICK_PX, p.y - CLICK_PX], [p.x + CLICK_PX, p.y + CLICK_PX]];
    const away = (f) => {
      if (f.geometry.type !== 'Point') return 0;
      const at = this.map.project(f.geometry.coordinates);
      return (at.x - p.x) ** 2 + (at.y - p.y) ** 2;
    };
    const found = this.map.queryRenderedFeatures(box, { layers }).map((f) => [away(f), f]);
    return found.length ? found.reduce((a, b) => (b[0] < a[0] ? b : a))[1].properties : null;
  }

  /** What is at screen point [p] among the points: shark gear, a wreck or an artificial reef; null if none. */
  describePoint(p) {
    const gear = this.on.sharkGear && this.nearest(p, ['fishing-shark-gear', 'fishing-shark-nets']);
    if (gear) return sharkInfo(gear);
    const wreck = this.on.wrecks && this.nearest(p, ['fishing-wrecks']);
    if (wreck) return wreckInfo(wreck);
    const reef = this.on.reefs && this.nearest(p, ['fishing-reefs']);
    return reef ? reefInfo(reef) : null;
  }

  /** The smallest closure at [p] (the most particular), or null. */
  closureAt(p) {
    if (!this.on.closures) return null;
    const found = this.map.queryRenderedFeatures(p, { layers: ['fishing-closures-fill'] }).map((f) => f.properties);
    return found.length ? found.reduce((a, b) => ((b.sz ?? Infinity) < (a.sz ?? Infinity) ? b : a)) : null;
  }

  describeArea(p) {
    const closure = this.closureAt(p);
    if (closure) return closureInfo(closure);
    const area = this.on.reefs && this.map.queryRenderedFeatures(p, { layers: ['fishing-reef-area-fill'] })[0];
    if (area) return reefInfo(area.properties);
    const nsw = this.on.nswReefs && this.map.getZoom() >= NSW_MIN_ZOOM && this.map.queryRenderedFeatures(p, { layers: ['fishing-nswreef-fill'] }).length;
    return nsw ? NSW_REEF_INFO : null;
  }

  /** A zone's details with a line naming the closure there too, so the zone doesn't hide it. */
  withClosure(p, info) {
    const closure = info && this.closureAt(p);
    if (!closure) return info;
    const name = text(closure.n);
    return { ...info, lines: [...info.lines, `Also here: ${closureBadge(closure.k)[0]}${name ? `: ${name}` : ''}. Check the current rules.`] };
  }
}
