# Third-party software

SeaBathy Desktop's own code is under the GNU GPL-3.0 in [`LICENSE`](LICENSE).
The app is built with, and ships, the open-source software below under its own
licences. Their full licence texts ship inside the app (Settings > Licences and
credits; in the source, `src/renderer/licenses.txt`). Map and data services are
listed separately in [`DATA_ATTRIBUTION.md`](DATA_ATTRIBUTION.md).

## Libraries

| Component | Version | Licence | Source |
| --- | --- | --- | --- |
| Electron (includes Chromium and Node.js) | 45.2.3 | MIT (Chromium's own notices ship in the exe as `LICENSES.chromium.html`) | https://github.com/electron/electron |
| MapLibre GL JS | 6.17.0 | BSD 3-Clause | https://github.com/maplibre/maplibre-gl-js |
| three.js | 0.170.0 | MIT | https://github.com/mrdoob/three.js |
| MapLibre's own dependencies: earcut, kdbush, potpack, quickselect, tinyqueue, pbf, gl-matrix, bidi-js, murmurhash-js, @mapbox/point-geometry, unitbezier, vector-tile and tiny-sdf, @maplibre/maplibre-gl-style-spec, geojson-vt, vt-pbf and mlt | (as installed) | ISC, BSD 2- and 3-Clause, MIT (mlt: MIT or Apache-2.0) | via https://github.com/maplibre/maplibre-gl-js |
| geotiff.js | 2.1.3 | MIT | https://github.com/geotiffjs/geotiff.js |
| proj4js | 2.12.1 | MIT | https://github.com/proj4js/proj4js |
| mgrs (used by proj4js) | 1.0.0 | MIT | https://github.com/proj4js/mgrs |
| wkt-parser (used by proj4js) | 1.6.0 | MIT | https://github.com/proj4js/wkt-parser |
| pako (used by geotiff.js) | 2.2.0 | MIT and Zlib | https://github.com/nodeca/pako |
| lerc (used by geotiff.js) | 3.0.0 | Apache-2.0 | https://github.com/Esri/lerc |
| zstddec (used by geotiff.js) | 0.1.0 | MIT and BSD 3-Clause | https://github.com/donmccurdy/zstddec |
| web-worker (used by geotiff.js) | 1.5.0 | Apache-2.0 | https://github.com/developit/web-worker |
| xml-utils (used by geotiff.js) | 1.10.2 | CC0-1.0 | https://github.com/DanielJDufour/xml-utils |
| quick-lru (used by geotiff.js) | 6.1.2 | MIT | https://github.com/sindresorhus/quick-lru |
| @petamoriken/float16 (used by geotiff.js) | 3.9.3 | MIT | https://github.com/petamoriken/float16 |
| better-sqlite3 (includes SQLite) | 13.0.3 | MIT (SQLite: public domain) | https://github.com/WiseLibs/better-sqlite3 |
| esbuild, electron-builder (build tools only) | 0.28.2, 26.18.0 | MIT | https://esbuild.github.io, https://www.electron.build |

The full licence texts of the npm packages are in each package's folder under
`node_modules/` after `npm install`; `npm ls --all` lists them with
their dependencies.
