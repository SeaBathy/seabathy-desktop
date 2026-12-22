# Changelog

## 1.1.9 — 2026-12-22

- **Depth files packed with Zstandard open again**, New Zealand's lidar depths among them: 1.1.8 stopped
  with an error about WebAssembly.
- **The credit is inside the depth files**, and opening a depth file that has one shows it on the chart.
- **Overseas high detail** still downloads when GMRT, which fills the gaps round it, sends an empty answer
  or is down: it is asked again, then the finer depths are saved without it and you are told.
- **Wind and current lines** stay evenly spread when you zoom out, with no dense patch left behind.

## 1.1.8 — 2026-12-10

Brings over what the Android app had gained by 1.5.8.

- **High-detail depths:** Get seabed depths now offers high detail for Australia, the USA, Canada,
  Europe, New Zealand and some Pacific islands, as well as worldwide. Draw a box on the chart; each
  file is saved with a note of its sources.
- **Make a chart:** turn a depth layer into a chart with your own lines, colours, soundings, safety
  depth and highlighted band, and save its lines and soundings.
- **On the chart:** contour lines, colour by slope, shallow water marked red, a scale bar, and a
  choice of position format.
- **Fishing tools:** find structure, the drift planner, and an export for a chartplotter's SD card.
- **Australia:** shipwrecks, artificial reefs, shark control gear, fishing closures and NSW seabed
  reefs. Marine park zones now include Tasmania's reserves and seasonal closures.
- **Ready-made maps:** the Australian coast at low and high tide, and satellite-estimated shallow
  depths. Map links you add are remembered.
- **Tides:** Maritime Safety Queensland's official predictions near its stations, and a tide window
  for routes.
- **Sea conditions:** water clarity (a rough visibility from satellite pictures). The sea and water
  lines of the box step through their maps. If a satellite's pictures stop, a fresher one is used:
  chlorophyll had been stuck at 20 November.
- **Credits and privacy:** EOX's current credit, now also on saved 3D pictures; suggested place
  names come from a list inside the app instead of OpenStreetMap's Nominatim, so your spots aren't
  sent anywhere; maps whose makers don't allow it can't be saved offline; the licences page has every
  data source, the source code link and the full GPL text.
- **Fixed:** depth files with empty tiles open properly, and the view no longer jumps back after a
  basemap loads.
- **Clearer terms:** the first-run terms now cover forecasts and modelled tides, changing marine
  park zones and fishing rules, protected wrecks (Underwater Cultural Heritage Act 2018), maps and
  links you add, and charts or GPX you put on a plotter. The no-warranty line now says it applies
  to the extent the law allows and keeps your rights under the Australian Consumer Law. The full
  terms link opens seabathy.com/terms in your browser. You'll be asked to agree once more.
- **Route wording:** route legs, least depth and fuel are marked as a guide or an estimate, and
  the route panel says it's a guide only, not for navigation.
- **Sea conditions:** a reminder to check the official marine forecast and warnings before you go.

## 1.1.7 — 2026-12-02

- **Smaller satellite saves:** EOX's Sentinel-2 satellite map can now be saved in areas of up to
  30,000 tiles each (other maps keep the 200,000 limit). Make the box smaller or lower the detail
  for a bigger area. Saving still keeps its gentle pace.
- **Clearer licence wording:** EOX's imagery is free for non-commercial use under CC BY-NC-SA 4.0
  with its credit; SeaBathy saves only small areas of it for personal offline use. In 3D the map
  is now called "Sentinel-2 satellite (EOX)".
- **Pipelines and submarine cables removed** from the buoys layer, now called "Buoys and beacons".
  Buoys, beacons, lights and mooring areas stay.
- **Credits:** licence links for OpenStreetMap (ODbL) and Creative Commons data, a note that
  SeaBathy simplified the government data, and the remaining libraries listed in
  THIRD_PARTY_NOTICES.md.

## 1.1.6 — 2026-11-18

- **Polite offline downloads:** saving a map keeps a steady pace (about 20 tiles a second), pauses
  whenever the map's server asks it to slow down, and stops if the server keeps refusing, instead
  of retrying. It then suggests a map service that gives you your own key.
- **Clearer wording:** the save screens say plainly that you're responsible for having the right
  to save a map offline.

## 1.1.5 — 2026-11-17

- **Tides anywhere, even inland:** a spot more than about 25 km from the sea used to give "No tides
  here". It now finds the nearest coast with tides (up to about 260 km away).
- **Sea conditions:** a spot moved out of its downloaded area gets the new area straight away.

## 1.1.4 — 2026-11-17

- **Offline saving follows each map's rules:** OpenStreetMap's own tile server and OpenTopoMap
  don't allow saving areas for offline use, and block apps that do, so SeaBathy Desktop no longer
  offers it for those two. Every other map can still be saved.

## 1.1.3 — 2026-11-16

- **The app starts again:** the 1.1.2 download was missing a file and stopped with an error
  before opening. Fixed, and the build now packs every file the app needs.
- **One agreement instead of notices everywhere:** on first launch you agree once that SeaBathy is
  not for navigation (also under Settings → Safety and terms, and at seabathy.com/terms). "Not for
  navigation" now always leads the credits line on the chart, and the repeated notices and extra
  tick boxes on the buoys layer and zones are gone.
- **Zone, ramp and name details open again:** clicking one on the chart did nothing (an error
  stopped the popup); it now shows the details.
- **Marine park zones rebuilt** from each authority's own zoning (Australian Marine Parks,
  GBRMPA, Queensland, NSW, SA and WA fishing orders) and grouped by the official zone name, not a
  rough category. Habitat protection and conservation park zones now show as limited fishing,
  WA's general use and recreation areas are no longer marked no-take, island land no longer
  shows as zones, and tapping a zone shows its official name and who publishes it.
- **Reef and island names:** names now read properly (McDonald, Le Geographe's), repeats close
  together are gone, and Antarctic and garbled names are left out.
- **Pipelines, cables and mooring areas** in the buoys layer: 20 tiny areas had been simplified to
  fewer than 4 corners; they're repaired.

## 1.1.2 — 2026-11-16

- **Save any online map offline:** "Save this area offline" now works with every online map;
  what you save, and keeping to each provider's terms, is up to you.
- **Licence:** SeaBathy Desktop is now under the GNU GPL-3.0: free to use, change and share, and
  any shared copy or changed version must stay free and open source.
- **Marine park zones** for every Australian marine park, Commonwealth and state: no-take zones in
  green, limited fishing in yellow, general use in blue. Show all zones or only the no-take ones,
  and click a zone for its park and what's allowed. A guide only: the official zoning map is the law.
- **Reef and island names**: named reefs, islands, shoals, banks and rocks around Australia, and
  Great Barrier Reef reef numbers close in.
- **Boat ramps** from OpenStreetMap.
- Quick switches for zones, names and ramps at the top of the layers panel.
- **Backup and restore** (Settings → Backup and restore): one file with your waypoints, routes,
  tracks and settings, in the same format as the phone app. A daily backup can go to any folder
  (a OneDrive or Google Drive folder works), keeping the newest five. A phone backup restored here
  adds its waypoints and routes.
- **Import KML and KMZ** (Google Earth) as well as GPX, from Settings or by dropping the file on the
  map: points become waypoints, lines routes.

## 1.1.1 — 2026-11-16

- **Temperature lines:** smooth, labelled lines over the sea temperature maps (satellite, breaks
  and at depth), every 0.25, 0.5, 1 or 2 degrees or spaced automatically, with whole degrees drawn
  heavier. Tiny rings from satellite noise are left out. Turn them off in Sea conditions.
- **Target temperature band:** set a range, say 24 to 26 °C, and water in it shows bright with bold
  edges while the rest is dimmed, on the map and in the colour key.
- **Eddy outlines:** the sea level map now draws lines at 10, 20 and 30 cm above (solid) and below
  (dashed) average, and marks warm (W) and cold (C) eddy middles with their height. Shown on every
  sea map, they are drawn in white over the other colours, as IMOS OceanCurrent does.
- **Sun, moon and solunar times** in the values box: sunrise, sunset, first light, moon phase, and
  solunar major and minor times (a traditional fishing guide, not a promise). Worked out on the
  computer, nothing downloaded.
- **Clearer labels:** "Surface temp", "Sea temp 10 m down", and sea level as "3 cm below average"
  (satellite height against its long-term average: higher often means a warm eddy, lower a cold one).
  "Saved areas" are now "Downloaded areas", "Round my spot" is "My spot", and the satellite switch
  is "Satellite sea maps" and lists what it downloads.

## 1.1.0 — 2026-11-15

- **Buoys, beacons, pipelines (beta):** a new map layer in Settings → Map display, off by default.
  It shows channel markers, cardinals, special marks, lights, moorings, offshore pipelines,
  submarine cables and mooring areas from free government data and OpenStreetMap, with chart-style
  icons; click a mark for its type and source. It is not for navigation: every time it is turned on,
  the app shows a warning that must be ticked first, and it starts off each time the app opens.
- **Metric by default:** sea temperature in °C and tides and waves in metres until you choose
  otherwise, wherever the PC is set to. Temperature at depth now starts at 10 m instead of 50 m.
- **Esri maps are no longer ready-made links,** to match the phone app: Esri's terms expect an
  ArcGIS account for app use. You can still add them yourself under Online map layers → Your own tile link, under your own
  terms with Esri. Maps you already added stay.

## 1.0.3 — 2026-11-13

- **Sentinel-2 is the built-in satellite map** in the 3D view, instead of Esri's. Esri World
  Imagery, Ocean and Topographic are still in the ready-made map links, and **Add a map link**
  takes any other map. If you had Esri satellite chosen, the 3D view now uses Sentinel-2.
- **Licences:** the libraries that come with the map engine are now listed, with their full
  licence texts, under Settings → Licences and credits.

## 1.0.2 — 2026-11-12

Small improvements to sea conditions.

- **Temperature at depth updates straight away:** choosing a new "How far down" downloads just that layer
  for the area on the chart, instead of waiting for the next full update.
- **Clearer values box:** surface temperature and chlorophyll, then the temperature at your chosen depth,
  then salinity and sea level, each on its own line.
- **Clearer names:** "Temperature at depth (model)", and a one-line explanation of temperature breaks.

## 1.0.1 — 2026-11-09

Security and maintenance update. Everything works as before.

- **Up-to-date browser engine:** Electron 45 (from 33), with the latest Chromium security fixes.
- **Map library:** MapLibre GL JS 6.17 (from 4.7), including a security fix.
- **Build tools:** esbuild 0.28 and electron-builder 26; `npm audit` reports no known vulnerabilities.
- **Smaller download:** the exe leaves out unused language packs and files for other platforms.
- **3D view:** a new **Sentinel-2 satellite** map that can be saved offline with "Save this area offline". Esri satellite stays in the list to look at, but can no longer be saved offline, because Esri's terms don't allow offline copies.

## 1.0.0 — 2026-11-09

First public release: the SeaBathy Android app for Windows.

- **Your own surveys:** GeoTIFF depth rasters, coloured with the phone's palettes and
  relief shading, and MBTiles charts. Open from Settings or drag onto the window.
- **Free seabed depths** for the area on screen, anywhere in the world (GMRT).
- **3D seabed view** of any depth layer, with satellite or offline maps draped on it.
- **Offline maps:** download the area on screen as MBTiles.
- **Tides and sea conditions,** saved for offline use, in the units you choose.
- **Waypoints and route planning,** with GPX import and export and depth checks
  along each leg.
- **No account, ads or analytics.** Portable: no install.

Not for navigation.
