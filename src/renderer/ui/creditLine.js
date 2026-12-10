// Credits on the chart and in 3D, with their links live: the map and data makers ask for the
// credit to be readable and, for some (Open-Meteo, OpenStreetMap), to be a link.

import { el } from './panels.js';

/** EOX's current wording for its 2024 satellite map (CC BY-NC-SA 4.0). */
export const EOX_CREDIT = 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)';
/** The wordings older versions saved with people's layers. */
const OLD_EOX = /Sentinel-2 cloudless - https:\/\/s2maps\.eu by EOX IT Services GmbH/g;

const LINKS = [
  [/https?:\/\/[^\s),;]+/, (m) => m],
  [/Open-Meteo\.com/, () => 'https://open-meteo.com/'],
  [/OpenStreetMap contributors/, () => 'https://www.openstreetmap.org/copyright'],
  [/OpenFreeMap/, () => 'https://openfreemap.org/'],
  [/OpenMapTiles/, () => 'https://www.openmaptiles.org/']
];
const ANY = new RegExp(LINKS.map(([r]) => `(${r.source})`).join('|'), 'g');

/** A credit as it should read now, whatever version saved it. */
export const currentCredit = (text) => String(text || '').replace(OLD_EOX, 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH');

/** [text] with its links live; they open in the browser. */
export function linked(text) {
  const out = document.createDocumentFragment();
  let at = 0;
  for (const m of text.matchAll(ANY)) {
    out.append(text.slice(at, m.index));
    const link = el('a', 'credit-link', m[0]);
    link.href = LINKS[m.slice(1).findIndex((g) => g !== undefined)][1](m[0]);
    link.target = '_blank';
    link.rel = 'noreferrer';
    out.append(link);
    at = m.index + m[0].length;
  }
  out.append(text.slice(at));
  return out;
}
