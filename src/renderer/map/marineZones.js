// Marine park zones (Commonwealth and every state, from each authority's own zoning),
// reef and island names, and boat ramps. Kept in step with the phone app's MarineZones.kt;
// the data is built by the Android repo's tools/zones. Seasonal zones carry "from" and "to"
// ("MM-DD", both days included) and are left out of season. This map has no fonts, so names
// are drawn as small images, made when first needed.
import ZONES from '../data/zones.geojson';
import PLACES from '../data/places.geojson';
import RAMPS from '../data/ramps.geojson';
import { prefs } from '../core.js';
import { addImageResolver } from './imageResolver.js';
import { closeMapInfo } from '../ui/mapInfo.js';

export const ZONES_CREDIT = 'Marine park zones: DCCEEW, GBRMPA, Queensland Government, NSW DPI, SA DEW, WA DPIRD, the LIST (State of Tasmania), CAPAD 2024 (CC BY)';
export const NAMES_CREDIT = 'Names: Geoscience Australia gazetteer, GBRMPA (CC BY 4.0)';
export const RAMPS_CREDIT = 'Boat ramps: © OpenStreetMap contributors';
export const NOT_OFFICIAL = 'A guide only, from government data as of November 2026 that can lag behind changes. The official zoning map and rules '
  + 'for the park are the law: check them before you fish. Edges are simplified and can be about 10 m out.';

export const ZoneMode = { OFF: 'OFF', NO_TAKE: 'NO_TAKE', ALL: 'ALL' };
export const ZONE_MODE_LABELS = { OFF: 'Off', NO_TAKE: 'No-take zones only', ALL: 'All zones' };

const COLOURS = { nt: '#22C55E', lim: '#EAB308', gen: '#60A5FA' };
const RANK = { nt: 3, lim: 2, gen: 1 };
const TEXT = 'txt:';
const EMPTY = { type: 'FeatureCollection', features: [] };

const SOURCE_NAMES = {
  DCCEEW: 'Australian Marine Parks (DCCEEW)', GBRMPA: 'Great Barrier Reef Marine Park Authority',
  'Qld Gov': 'Queensland Government', 'NSW DPI': 'NSW DPI Fisheries', 'SA DEW': 'SA Department for Environment and Water',
  'WA DPIRD': 'WA DPIRD fishing orders', 'TAS LIST': 'the LIST, State of Tasmania (marine reserves)', CAPAD: 'CAPAD 2024 (park outline)',
};

/** Waters where CAPAD gives only the park outline, not its zoning. */
const OUTLINE_ONLY = ['WA', 'NT', 'VIC', 'TAS'];

// ---------------------------------------------------------------- seasonal zones
// A season may run over the new year ("from" after "to"). The seasonal zones are in South Australia,
// so the day is taken there. A season that can't be read counts as all year: the safe side.

const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const readable = (value) => typeof value === 'string' && MMDD.test(value);

/** Today as "MM-DD" in Adelaide. */
export function seasonToday(date = new Date()) {
  const parts = {};
  for (const part of new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Adelaide', month: '2-digit', day: '2-digit' }).formatToParts(date)) parts[part.type] = part.value;
  return `${parts.month}-${parts.day}`;
}

/** Whether a zone with this season applies on [today]; true for no season or one that can't be read. */
export function inSeason(from, to, today = seasonToday()) {
  if (!readable(from) || !readable(to)) return true;
  return from <= to ? today >= from && today <= to : today >= from || today <= to;
}

/** "1 Nov to 30 Apr", or null when there is no season that can be read. */
export function seasonLabel(from, to) {
  if (!readable(from) || !readable(to)) return null;
  const day = (mmdd) => `${Number(mmdd.slice(3))} ${MONTHS[Number(mmdd.slice(0, 2)) - 1]}`;
  return `${day(from)} to ${day(to)}`;
}

/**
 * The same test as inSeason as a map layer filter, for [today]. "MM-DD" strings sort in date order,
 * so plain string comparison works. Anything that isn't a 5-letter string counts as all year.
 */
export function seasonFilter(today) {
  const from = ['get', 'from'];
  const to = ['get', 'to'];
  const unreadable = (value) => ['any', ['!=', ['typeof', value], 'string'], ['!=', ['length', ['to-string', value]], 5]];
  const [f, t] = [['to-string', from], ['to-string', to]];
  return ['any', unreadable(from), unreadable(to),
    ['case', ['<=', f, t], ['all', ['<=', f, today], ['<=', today, t]], ['any', ['<=', f, today], ['<=', today, t]]]];
}

// q: n park, z official zone name, s waters, src authority, c class, from and to its season.
export function describeZone(q) {
  const restricted = /restricted access|preservation|closed to public/i.test(q.z || '');
  // A CAPAD park outline: the park's own zoning, sanctuary zones included, isn't in the data.
  const outlineOnly = q.src === 'CAPAD' && OUTLINE_ONLY.includes(q.s);
  const [badge, fishing] = q.c === 'nt' ? ['No-take zone', `No fishing or collecting of any kind.${restricted ? ' Entry is also restricted.' : ''}`]
    : q.c === 'lim' ? ['Limited fishing', "Some fishing is allowed, with limits on gear, methods or species. Check this zone's rules."]
      : ['General use', outlineOnly ? "Park outline: zoning isn't shown here and it may include sanctuary zones. Check the official zoning map."
        : "May be allowed under the park's rules. Check the official rules."];
  const season = seasonLabel(q.from, q.to);
  return {
    badge, colour: COLOURS[q.c] || COLOURS.gen, title: q.n || badge,
    subtitle: [q.z, q.s === 'COM' ? 'Commonwealth waters' : q.s].filter(Boolean).join(' · '),
    lines: [`Fishing: ${fishing}`, season && `Seasonal: applies ${season}`, q.src && `Zoning from: ${SOURCE_NAMES[q.src] || q.src}`],
    fine: `${NOT_OFFICIAL} ${ZONES_CREDIT}`
  };
}

/** A label as an image: "txt:<colour>~<text>", with a dark halo. ("|" is the buoy icons' separator.) */
function textImage(id) {
  const [colour, ...rest] = id.slice(TEXT.length).split('~');
  const lines = rest.join('~').split('\n');
  const ratio = 2;
  const size = 11 * ratio;
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = `600 ${size}px system-ui, sans-serif`;
  g.font = font;
  const w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + 8 * ratio;
  const h = Math.ceil(size * 1.25 * lines.length) + 4 * ratio;
  c.width = w;
  c.height = h;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 3 * ratio;
  g.strokeStyle = '#0B1622';
  g.fillStyle = colour;
  lines.forEach((l, i) => {
    const y = 2 * ratio + size * 1.25 * (i + 0.5);
    g.strokeText(l, w / 2, y);
    g.fillText(l, w / 2, y);
  });
  return { data: g.getImageData(0, 0, w, h), ratio };
}

function rampIcon() {
  const s = 2;
  const c = document.createElement('canvas');
  c.width = 22 * s;
  c.height = 22 * s;
  const g = c.getContext('2d');
  g.fillStyle = '#0284C7';
  g.strokeStyle = '#fff';
  g.lineWidth = 1.5 * s;
  g.beginPath();
  g.roundRect(1 * s, 1 * s, 20 * s, 20 * s, 5 * s);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(4 * s, 17 * s); g.lineTo(18 * s, 17 * s); g.lineTo(18 * s, 13 * s); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(7 * s, 9 * s); g.lineTo(16 * s, 9 * s); g.lineTo(14 * s, 12 * s); g.lineTo(9 * s, 12 * s); g.closePath(); g.fill();
  return g.getImageData(0, 0, c.width, c.height);
}

/** The no-take zones in force today that reach into the box { west, south, east, north }: { name, rings }, for the plotter export. */
export function noTakeZones(box) {
  const today = seasonToday();
  const reaches = (ring) => {
    let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of ring) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }
    return e >= box.west && w <= box.east && n >= box.south && s <= box.north;
  };
  return ZONES.features.filter(({ properties: q }) => q.c === 'nt' && inSeason(q.from, q.to, today)).map(({ properties: q, geometry: g }) => ({
    name: [...new Set([q.n, q.z].filter(Boolean))].join(' · '),
    rings: (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat().filter(reaches)
  })).filter((zone) => zone.rings.length);
}

/** The box round a click that counts as on a mark. */
const around = (p) => [[p.x - 11, p.y - 11], [p.x + 11, p.y + 11]];

export class MarineZones {
  constructor(map) {
    this.map = map;
    this.mode = ZoneMode[prefs.getString('zones_mode')] || ZoneMode.OFF;
    this.names = prefs.getBoolean('zones_names', false);
    this.ramps = prefs.getBoolean('zones_ramps', false);
    this.day = '';
    this.given = new Set();
    // The seasonal zones come and go with the date, even when the app is left running.
    setInterval(() => { if (this.day !== seasonToday()) this.apply(); }, 3_600_000);
    addImageResolver(map, (id) => {
      if (!id?.startsWith(TEXT)) return false;
      const { data, ratio } = textImage(id);
      map.addImage(id, data, { pixelRatio: ratio });
      return true;
    });
  }

  get acknowledged() { return prefs.getBoolean('zones_ack', false); }
  acknowledge() { prefs.put('zones_ack', true); }
  get anyShown() { return this.mode !== ZoneMode.OFF || this.names || this.ramps; }

  credits() {
    return [this.mode !== ZoneMode.OFF && ZONES_CREDIT, this.names && NAMES_CREDIT, this.ramps && RAMPS_CREDIT].filter(Boolean);
  }

  setMode(m) { this.mode = m; prefs.put('zones_mode', m); this.apply(); }
  setNames(on) { this.names = on; prefs.put('zones_names', on); this.apply(); }
  setRamps(on) { this.ramps = on; prefs.put('zones_ramps', on); this.apply(); }

  /** The zone areas: under the buoys and the user's own marks. */
  installAreas() {
    const map = this.map;
    if (map.getSource('zones-src')) return;
    this.given.clear();
    map.addSource('zones-src', { type: 'geojson', data: EMPTY });
    const colour = ['match', ['get', 'c'], 'nt', COLOURS.nt, 'lim', COLOURS.lim, COLOURS.gen];
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones-src',
      paint: { 'fill-color': colour, 'fill-opacity': ['match', ['get', 'c'], 'nt', 0.3, 'lim', 0.14, 0.07] } });
    map.addLayer({ id: 'zones-line', type: 'line', source: 'zones-src',
      paint: { 'line-color': colour, 'line-opacity': 0.9,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'c'], 'nt', 1.2, 0.6], 12, ['match', ['get', 'c'], 'nt', 2.6, 1.2]] } });
    map.addLayer({ id: 'zones-label', type: 'symbol', source: 'zones-src', minzoom: 8,
      layout: { 'icon-image': ['match', ['get', 'c'],
        'nt', ['concat', TEXT, '#BBF7D0~NO TAKE\n', ['get', 'n']],
        'lim', ['concat', TEXT, '#FEF08A~Limited fishing\n', ['get', 'n']],
        ['concat', TEXT, '#BFDBFE~', ['get', 'n']]] } });
    this.apply();
  }

  /** Names and ramps: above everything else on the chart. */
  installPoints() {
    const map = this.map;
    if (map.getSource('places-src')) return;
    map.addSource('places-src', { type: 'geojson', data: EMPTY });
    map.addSource('ramps-src', { type: 'geojson', data: EMPTY });
    if (!map.hasImage('ramp-icon')) map.addImage('ramp-icon', rampIcon(), { pixelRatio: 2 });
    const underwater = ['in', ['get', 'k'], ['literal', ['reef', 'shoal', 'bank', 'seamount']]];
    const label = { 'icon-image': ['concat', TEXT, ['case', underwater, '#7DD3FC', '#F1F5F9'], '~', ['get', 'n']],
      'icon-padding': 4, 'symbol-sort-key': ['match', ['get', 'k'], 'island', 0, 'reef', 1, 2] };
    map.addLayer({ id: 'places-label', type: 'symbol', source: 'places-src', minzoom: 7, filter: ['!', ['has', 'id']], layout: label });
    // Numbered reefs ("Reef 19-131") only close in, so the names stay readable further out.
    map.addLayer({ id: 'places-label-numbered', type: 'symbol', source: 'places-src', minzoom: 10, filter: ['has', 'id'], layout: label });
    map.addLayer({ id: 'ramps', type: 'symbol', source: 'ramps-src', minzoom: 8,
      layout: { 'icon-image': 'ramp-icon', 'icon-allow-overlap': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 14, 1] } });
    this.apply();
  }

  apply() {
    const map = this.map;
    // Each file is megabytes of shapes: the map only gets it once its layer is on.
    for (const [id, data, on] of [['zones-src', ZONES, this.mode !== ZoneMode.OFF], ['places-src', PLACES, this.names], ['ramps-src', RAMPS, this.ramps]]) {
      if (!on || this.given.has(id) || !map.getSource(id)) continue;
      map.getSource(id).setData(data);
      this.given.add(id);
    }
    const vis = (on) => (on ? 'visible' : 'none');
    this.day = seasonToday();
    const season = seasonFilter(this.day);
    const filter = this.mode === ZoneMode.NO_TAKE ? ['all', ['==', ['get', 'c'], 'nt'], season] : season;
    for (const id of ['zones-fill', 'zones-line', 'zones-label']) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, 'visibility', vis(this.mode !== ZoneMode.OFF));
      map.setFilter(id, filter);
    }
    for (const id of ['places-label', 'places-label-numbered']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis(this.names));
    if (map.getLayer('ramps')) map.setLayoutProperty('ramps', 'visibility', vis(this.ramps));
    if (!this.anyShown) closeMapInfo();
  }

  /** A boat ramp or the strictest zone in force at screen point [p], or null. */
  describe(p) {
    const ramp = this.ramps && this.map.queryRenderedFeatures(around(p), { layers: ['ramps'] })[0];
    if (ramp) {
      return {
        badge: 'Boat ramp', colour: '#0284C7', title: ramp.properties.n || 'Boat ramp', lines: [ramp.properties.fee && 'A fee applies.'],
        fine: `From OpenStreetMap: check it's open and suits your boat. ${RAMPS_CREDIT}`
      };
    }
    if (this.mode === ZoneMode.OFF) return null;
    const today = seasonToday();
    const zone = this.map.queryRenderedFeatures(p, { layers: ['zones-fill'] }).map((f) => f.properties)
      .filter((q) => inSeason(q.from, q.to, today)).sort((a, b) => (RANK[b.c] || 0) - (RANK[a.c] || 0))[0];
    return zone ? describeZone(zone) : null;
  }

  /** The reef or island name at [p], or null. */
  describeName(p) {
    const place = this.names && this.map.queryRenderedFeatures(around(p), { layers: ['places-label', 'places-label-numbered'] })[0]?.properties;
    return place ? { badge: (place.k || 'place').replace(/^./, (x) => x.toUpperCase()), colour: '#7DD3FC', title: place.n, fine: NAMES_CREDIT } : null;
  }
}
