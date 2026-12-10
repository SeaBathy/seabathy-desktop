// The phone's fixed choices: GeoTIFF quality (settings/RasterQuality.kt) and
// ready-made online map layers (settings/XyzTilePresets.kt).

import { prefs } from '../core.js';
import { EOX_CREDIT } from '../ui/creditLine.js';

/** maxDimension: the overview's longest edge; tilePixels: detail tile size. */
export const RASTER_QUALITIES = [
  { id: 'battery', label: 'Battery saver', detail: 'older or low-memory computers', maxDimension: 1024, tilePixels: 256 },
  { id: 'standard', label: 'Standard', detail: 'most computers', maxDimension: 1600, tilePixels: 384 },
  { id: 'high', label: 'High', detail: 'sharp — needs more memory', maxDimension: 2560, tilePixels: 512 },
  { id: 'maximum', label: 'Maximum', detail: 'full detail — recent computers', maxDimension: 4096, tilePixels: 768 }
];

/** The saved quality; a PC starts at High. */
export function rasterQuality() {
  return RASTER_QUALITIES.find((q) => q.id === prefs.getString('raster_quality')) || RASTER_QUALITIES[2];
}

const GIBS_CREDIT = "Imagery: NASA Global Imagery Browse Services (GIBS), part of NASA's ESDIS";
/** NASA's daily picture of the world: "default" is always the latest. */
const gibsTrueColour = (layer) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`;

/**
 * Ready-made map links, as on the phone (settings/XyzTilePresets.kt). Every entry is a public
 * endpoint whose provider permits use in a free app with attribution. Services whose terms need
 * an account or licence for app use are not built in; people can still add a map link of their
 * own, if its terms allow it, with the credit they type. [overlayOnly]: it has gaps (a coastal
 * strip, say), so it is offered as a layer and not as the basemap. [offline] false: never saved.
 */
/** What a WMS link has in place of {z}, {x} and {y}: the tile's corners in web mercator metres. */
export const BBOX_TOKEN = '{bbox-epsg-3857}';

/**
 * Geoscience Australia's DEA Tidal Composites (CC BY 4.0, 2024): Sentinel-2 at the lowest or highest
 * 15% of tides, 10 m, the whole Australian coast.
 */
const deaTidal = (style) => 'https://ows.dea.ga.gov.au/?service=WMS&version=1.3.0&request=GetMap&layers=ga_s2_tidal_composites_cyear_3' +
  `&styles=${style}&crs=EPSG:3857&time=2024-01-01&width=256&height=256&format=image/png&transparent=true&bbox=${BBOX_TOKEN}`;
const DEA_TIDAL_CREDIT = 'DEA Tidal Composites © Commonwealth of Australia (Geoscience Australia), CC BY 4.0, doi:10.26186/150381; contains modified Copernicus Sentinel data';

export const XYZ_PRESETS = [
  {
    id: 'eox_s2cloudless', label: 'Sentinel-2 satellite', description: 'Cloud-free satellite picture of the world, 10 m detail (EOX, 2024)',
    urlTemplate: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', attribution: EOX_CREDIT, category: 'SATELLITE', maxZoom: 15
  },
  {
    id: 'gibs_true_colour_n20', label: 'Latest true colour (NOAA-20)',
    description: "Yesterday or today's satellite pass, about 250 m: water colour, clouds, river plumes. Worldwide",
    urlTemplate: gibsTrueColour('VIIRS_NOAA20_CorrectedReflectance_TrueColor'), attribution: GIBS_CREDIT, category: 'SATELLITE', maxZoom: 9
  },
  {
    id: 'gibs_true_colour_n21', label: 'Latest true colour (NOAA-21)',
    description: 'The same from another satellite, passing at another time: try it if clouds hide the first',
    urlTemplate: gibsTrueColour('VIIRS_NOAA21_CorrectedReflectance_TrueColor'), attribution: GIBS_CREDIT, category: 'SATELLITE', maxZoom: 9
  },
  {
    id: 'dea_tidal_low', label: 'Coast at low tide (DEA)',
    description: "Cloud-free satellite picture of the Australian coast at low tide, 10 m (2024): banks, channels and reef flats. Offshore Great Barrier Reef reefs aren't in it",
    urlTemplate: deaTidal('low_true'), attribution: DEA_TIDAL_CREDIT, category: 'SATELLITE', maxZoom: 15, overlayOnly: true
  },
  {
    id: 'dea_tidal_high', label: 'Coast at high tide (DEA)', description: 'The same at high tide, to compare with the low-tide picture. Australian coast only',
    urlTemplate: deaTidal('high_true'), attribution: DEA_TIDAL_CREDIT, category: 'SATELLITE', maxZoom: 15, overlayOnly: true
  },
  {
    id: 'cmems_sdb_coastal', label: 'Satellite-estimated shallow depths (Copernicus)',
    description: 'Depths of 0 to 40 m estimated from satellite pictures, about 100 m detail, coasts worldwide: pale is shallow, dark is deeper. An estimate, not for navigation. Online only',
    urlTemplate: 'https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001/cmems_obs-sdb_glo_phy_comp_my_100m-l4-s2_static_202511/height' +
      '&STYLE=cmap:ice,range:-40/0&TILEMATRIXSET=EPSG:3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png',
    attribution: 'Generated using E.U. Copernicus Marine Service Information; https://doi.org/10.48670/mds-00364', category: 'NAUTICAL', maxZoom: 10, offline: false, overlayOnly: true
  },
  {
    id: 'usgs_imagery', label: 'USGS Imagery', description: 'Public domain aerial imagery, best over the USA',
    urlTemplate: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    attribution: 'USGS The National Map', category: 'SATELLITE', maxZoom: 16
  },
  {
    id: 'openstreetmap', label: 'OpenStreetMap', description: 'Standard OSM street map',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '(c) OpenStreetMap contributors', category: 'STREET', maxZoom: 19
  },
  {
    id: 'opentopomap', label: 'OpenTopoMap', description: 'Topographic contours and hillshading',
    urlTemplate: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '(c) OpenStreetMap contributors, SRTM, OpenTopoMap (CC-BY-SA)', category: 'TOPOGRAPHIC', maxZoom: 17
  }
];

/** Whether a link says which tile it wants: {z}, {x} and {y}, or a WMS link's corners. */
export const hasTileTokens = (url) => ['{z}', '{x}', '{y}'].every((t) => url.includes(t)) || url.includes(BBOX_TOKEN);

/** The link for tile [z]/[x]/[y]. Kept the same as main.js's tileUrl, which saves maps offline. */
export function tileUrl(template, z, x, y) {
  const side = 40075016.685578488 / 2 ** z;
  const west = x * side - 20037508.342789244;
  const north = 20037508.342789244 - y * side;
  return template.replace('{z}', z).replace('{x}', x).replace('{y}', y).replace(BBOX_TOKEN, [west, north - side, west + side, north].join(','));
}

/** Why a tile link won't work, or null when it will. */
export function xyzValidationError(urlTemplate) {
  const url = urlTemplate.trim();
  if (!url) return 'Enter an XYZ tile URL';
  if (!/^https?:\/\//i.test(url)) return 'URL must start with http:// or https://';
  if (!hasTileTokens(url)) return 'URL must contain {z}, {x} and {y}';
  return null;
}
