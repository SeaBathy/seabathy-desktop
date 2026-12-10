// Australia's coastline for charts, as on the phone (map/Coastline.kt): Geoscience Australia's GEODATA
// COAST 100K (CC BY 4.0), packed the way AT5 Chart Maker packs it. A chart draws its land and shore from
// this rather than from the depth file's own heights, whose land comes out in blocks.

import { api } from '../core.js';

export const COAST_CREDIT = 'Coastline © Commonwealth of Australia (Geoscience Australia), CC BY 4.0';

export const worldX = (lng) => (lng + 180) / 360;
export const worldY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360)) / Math.PI) / 2;

/** The rings among [rings] whose box meets [west]..[east], [south]..[north] (degrees). */
export const ringsNear = (rings, west, south, east, north) => rings.filter((r) => r.east >= west && r.west <= east && r.north >= south && r.south <= north);

/** Whether a point (Web Mercator, 0 to 1 across and down) is on land: inside an odd number of [rings]. */
export function isLand(rings, wx, wy) {
  let inside = false;
  for (const { x, y } of rings) {
    for (let i = 0, j = x.length - 1; i < x.length; j = i++) {
      if (y[i] > wy !== y[j] > wy && wx < ((x[j] - x[i]) * (wy - y[i])) / (y[j] - y[i]) + x[i]) inside = !inside;
    }
  }
  return inside;
}

/**
 * Reads a `.land` file: "S2ALAND1", a count, then for each polygon its box, its length and its rings,
 * as zigzag varint steps of 1e-7 degrees. Answers the rings (outlines and holes) as { x, y } in Web
 * Mercator world coordinates, with each one's box in degrees.
 */
export function parseLand(bytes) {
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 8)) !== 'S2ALAND1') throw new Error('not a coastline file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  // Steps can pass 32 bits (a ring's first point is a step from 0), so no bitwise sums on them.
  const varint = () => {
    let result = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = bytes[at++];
      result += (b & 127) * scale;
      if (b < 128) return result;
    }
  };
  const step = () => {
    const v = varint();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  };
  const rings = [];
  for (let polygon = view.getInt32(8, true); polygon > 0; polygon--) {
    const end = at + 20 + view.getInt32(at + 16, true);
    at += 20;
    for (let ring = varint(); ring > 0; ring--) {
      const n = varint();
      const r = { x: new Float64Array(n), y: new Float64Array(n), west: Infinity, south: Infinity, east: -Infinity, north: -Infinity };
      let lon = 0;
      let lat = 0;
      for (let i = 0; i < n; i++) {
        lon += step();
        lat += step();
        const lng = lon / 1e7;
        const la = lat / 1e7;
        r.x[i] = worldX(lng);
        r.y[i] = worldY(la);
        if (lng < r.west) r.west = lng;
        if (lng > r.east) r.east = lng;
        if (la < r.south) r.south = la;
        if (la > r.north) r.north = la;
      }
      if (n >= 3) rings.push(r);
    }
    at = end;
  }
  return rings;
}

let loading = null;

/** The built-in coastline's rings, read once; none if it can't be read (charts then use the depth file's shore). */
export const loadCoast = () => (loading ??= api.coastline().then((bytes) => parseLand(new Uint8Array(bytes)), () => []));
