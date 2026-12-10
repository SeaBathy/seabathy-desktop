'use strict';

// The nearest named place to a spot, from the built-in list (GeoNames, CC BY 4.0), to suggest a
// name for a new tide spot. Works offline and sends nothing anywhere. The list is the phone app's
// (its tools/build_place_names.py): towns, suburbs, bays, reefs, islands, points and the like in
// Australia and New Zealand, and towns of 1,000 people or more elsewhere.

const fsp = require('fs/promises');
const path = require('path');

const FILE = path.join(__dirname, 'data', 'placenames.bin');
const MAGIC = 0x5342504e; // "SBPN"
/** Further than this from every named place, no name is suggested. */
const MAX_KM = 20;

/** The name of the place nearest [lat], [lng] within [maxKm] in the list [d], or null. */
function nearestIn(d, lat, lng, maxKm = MAX_KM) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || d.readInt32BE(0) !== MAGIC || d.readInt32BE(4) !== 1) return null;
  const count = d.readInt32BE(8);
  const band = maxKm / 110; // degrees of latitude
  const kmPerLngDegree = 111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  let at = 12;
  let best = null;
  let bestKm2 = maxKm * maxKm;
  for (let i = 0; i < count && at + 9 <= d.length; i++) {
    const pLat = d.readInt32BE(at) / 1e4;
    const pLng = d.readInt32BE(at + 4) / 1e4;
    const from = at + 9;
    at = from + d[at + 8];
    if (pLat > lat + band) break; // sorted by latitude: none nearer from here on
    if (pLat < lat - band) continue;
    const apart = Math.abs(pLng - lng) % 360;
    const dx = Math.min(apart, 360 - apart) * kmPerLngDegree; // the short way, across the 180° line too
    const dy = (pLat - lat) * 110.57;
    if (dx * dx + dy * dy < bestKm2) {
      bestKm2 = dx * dx + dy * dy;
      best = [from, at];
    }
  }
  return best && d.toString('utf8', best[0], best[1]);
}

const nearestPlace = async (lat, lng) => nearestIn(await fsp.readFile(FILE), lat, lng);

module.exports = { nearestPlace, nearestIn };
