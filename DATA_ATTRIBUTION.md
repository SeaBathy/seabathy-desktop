# SeaBathy Desktop data attribution

SeaBathy does not own any bathymetry, chart or map data, and it ships and hosts no charts. You
download depths in the app from the sources below, or open files of your own. Only open files you
have the right to use; don't use files made from commercial chart products or scraped map tiles.

## Data files built into the app

A few small data files are built in. They are made by SeaBathy from open data. They are not
covered by the app's GPL-3.0 licence; each keeps its source's licence, credited in the sections
below:

| File (under `src/`) | Licence |
| --- | --- |
| `renderer/data/ramps.geojson` (boat ramps) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors |
| `renderer/data/navlines.geojson` (mooring areas, anchorages, marinas) | ODbL 1.0, © OpenStreetMap contributors |
| `renderer/data/navmarks.geojson` | features marked `"src":"OpenStreetMap"`: ODbL 1.0, © OpenStreetMap contributors; the rest: each state's or AMSA's CC BY licence |
| `renderer/data/zones.geojson`, `places.geojson` | CC BY (see the marine park zones section) |
| `renderer/data/wrecks.geojson`, `sites.geojson`, `closures.geojson` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) or [CC BY 3.0 AU](https://creativecommons.org/licenses/by/3.0/au/) (see the shipwrecks section) |
| `renderer/data/msq_stations.json` (Queensland tide stations) | CC BY 4.0, © State of Queensland |
| `renderer/data/ausseabed.json` | a list of AusSeabed surveys and models (names, links, credits), from Geoscience Australia's catalogue, CC BY 4.0 |
| `data/placenames.bin` (names suggested for new tide spots) | [GeoNames](https://www.geonames.org/), CC BY 4.0 |
| `data/australia_coast.land` (land and shore of charts made in the app) | [GEODATA COAST 100K 2004](https://pid.geoscience.gov.au/dataset/ga/61395), © Commonwealth of Australia (Geoscience Australia), CC BY 4.0 |

They are the same files as the Android app's; the scripts that build them are in
[its `tools/` folder](https://github.com/SeaBathy/seabathy-android/tree/main/tools). SeaBathy
simplified this data as described below (positions rounded, lines and areas simplified, types
mapped to chart symbols). None of the data owners endorse SeaBathy.

## Online maps

The maps below are fetched straight from each provider while you look at them; this project doesn't
host or redistribute their tiles. The app shows each map's credit on screen while it is shown, on
the chart and in the 3D view, and prints it along the foot of a saved 3D picture.

| Map | Credit shown | Provider's terms on offline copies |
| --- | --- | --- |
| OpenFreeMap Dark / Liberty (basemaps; free, no account or key) | OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors | Basemap only: not offered for download. OpenStreetMap data is under the [ODbL](https://opendatacommons.org/licenses/odbl/) |
| OpenStreetMap | © OpenStreetMap contributors | Can't be saved in the app: the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) bans bulk downloads. Data under the [ODbL](https://opendatacommons.org/licenses/odbl/) |
| OpenTopoMap | © OpenStreetMap contributors, SRTM, OpenTopoMap (CC-BY-SA) | Can't be saved in the app: it asks for no bulk downloads |
| USGS Imagery | USGS The National Map | Allowed (US public domain) |
| OpenSeaMap seamarks | © OpenSeaMap contributors | Shown online only |
| Sentinel-2 cloudless 2024 (EOX), the built-in satellite map (also in 3D) | EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024) | Free for non-commercial use under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) with its credit. SeaBathy's own limit is 30,000 tiles for each saved area, for personal use, at a gentle pace |
| Coast at low tide / high tide (DEA Tidal Composites, 2024, Geoscience Australia's WMS) | DEA Tidal Composites © Commonwealth of Australia (Geoscience Australia), CC BY 4.0, doi:10.26186/150381; contains modified Copernicus Sentinel data | Allowed: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cite: Newey, V., Bishop-Taylor, R., Phillips, C., Sagar, S. (2025). Digital Earth Australia Tidal Composites. Geoscience Australia, Canberra. https://doi.org/10.26186/150381 |
| Satellite-estimated shallow depths (Copernicus Marine, BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001; map tiles, not the raw data) | Generated using E.U. Copernicus Marine Service Information; https://doi.org/10.48670/mds-00364 | Shown online only. An estimate from satellite pictures, about 100 m, 0 to 40 m: not for navigation |
| Latest true colour (NASA Global Imagery Browse Services, VIIRS) | Imagery: NASA Global Imagery Browse Services (GIBS), part of NASA's ESDIS | NASA data, no restriction on use; credit requested |

"Save this area offline" (also in the 3D view) works with the built-in satellite map and with map
links you add, except OpenStreetMap, OpenTopoMap and the online-only maps above. Some map services
need an account or licence for use in apps, so they are not built in. You can add a map link of
your own if its terms allow it; the app shows the credit you type with it.

You are responsible for following the terms of any map or link you add yourself, including limits
on request volume, offline copies and commercial use.

## Tides and place names

| Data | Source | Terms |
| --- | --- | --- |
| Official tide predictions near Queensland tide stations | Maritime Safety Queensland's predicted high and low tides for 77 stations (and its 10-minute predictions where a curve through the highs and lows is a poor fit), downloaded straight from [data.qld.gov.au](https://www.data.qld.gov.au/) when a tide spot is near a station | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), © State of Queensland (Department of Transport and Main Roads); credited on the tide screen |
| Tide heights everywhere else | Open-Meteo Marine API (`sea_level_height_msl`), with E.U. Copernicus Marine Service Information. The app fits tide harmonics to this data to work offline | CC BY 4.0; free for non-commercial use |
| Place search | Open-Meteo Geocoding API (GeoNames data) | CC BY 4.0 |
| Suggested name for a new tide spot | [GeoNames](https://www.geonames.org/), built into the app: nothing is sent | CC BY 4.0; credited beside the suggested name |

Tides are modelled, not an official tide table, except near a Maritime Safety Queensland station.
The app says which it shows.

## Sea conditions

Sea conditions are downloaded from these free services and saved on the PC only. The app shows
their credit on the map while they're shown.

| Data | Source | Terms |
| --- | --- | --- |
| Currents, waves, swell, sea temperature forecast | Open-Meteo Marine API, with E.U. Copernicus Marine Service Information (Météo-France SMOC and MFWAM), ECMWF, DWD and NOAA models | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); free for non-commercial use |
| Wind and gusts | Open-Meteo Forecast API (ECMWF, NOAA GFS and other national models) | CC BY 4.0; free for non-commercial use |
| Satellite sea temperature | NASA JPL MUR SST v4.1, via NOAA CoastWatch ERDDAP; backup NOAA Geo-polar Blended (GHRSST) | Free and open; credit the source |
| Satellite chlorophyll, 5 days blended | NOAA-20 VIIRS daily, via NOAA CoastWatch; then Copernicus Sentinel-3A OLCI, then NASA Aqua MODIS: the first with a picture from the last 10 days | Free to use and redistribute. Sentinel data must carry "Contains modified Copernicus Sentinel data" |
| Water clarity, 5 days blended (shown as a rough visibility, about 1.7 / Kd490 metres: an estimate) | NASA Ocean Biology Processing Group, Aqua MODIS Kd490, near-real-time, daily, 4 km, via NOAA CoastWatch West Coast (ERDDAP dataset erdMH1kd4901day_R2022NRT) | [NASA open data](https://science.nasa.gov/earth-science/earth-science-data/data-information-policy/); credit requested |
| Sea level anomaly | NOAA CoastWatch blended altimetry (Sentinel-3, CryoSat-2, Jason, SARAL), generated using AVISO+ products | Free to use and redistribute with this credit: "Data courtesy of NOAA; Sentinel data courtesy of Copernicus Program; Generated using AVISO+ products" |
| Salinity | NOAA CoastWatch SMAP, then SMOS, daily | Free to use and redistribute |
| Temperature at depth | HYCOM Consortium (ESPC-D-V02 ocean model) | Public release; demonstration product with no guarantee of availability |

The forecasts come from models about 8 km apart. Near the shore, round headlands and in narrow
channels the real current can be very different.

## Seabed depths

"Get seabed depths" asks these services for the box you draw. Nothing passes through SeaBathy. Each
file is saved with a `_sources.txt` beside it that names its sources. None of them are to be used
for navigation.

| Depths | Source | Terms |
| --- | --- | --- |
| Worldwide | GMRT, Global Multi-Resolution Topography (Ryan et al. 2009, doi:10.1029/2008GC002332); also fills the gaps in high detail outside Australia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| High detail, Australia | Flukes, E. (2026), Multi-resolution bathymetry composite surface for Australian waters (EEZ), Institute for Marine and Antarctic Studies (IMAS), doi:10.25959/Y9VF-V723 | CC BY 4.0 |
| High detail, Australia, when IMAS's server can't be reached | Geoscience Australia's AusBathyTopo depth models and regional compilations, © Commonwealth of Australia (Geoscience Australia), and AusSeabed surveys, © Commonwealth of Australia (Geoscience Australia, Australian Hydrographic Office) and the other survey owners, from AusSeabed's map server and public files | CC BY 4.0 |
| High detail, USA | NOAA NCEI coastal DEMs, from NOAA's DEM global mosaic | US public domain |
| High detail, Canada | Canadian Hydrographic Service NONNA-10 non-navigational bathymetry. Contains information licensed under the Open Government Licence - Canada | [Open Government Licence - Canada](https://open.canada.ca/en/open-government-licence-canada) |
| High detail, Europe | EMODnet Bathymetry Consortium (2024), EMODnet Digital Bathymetry (DTM 2024) | CC BY 4.0 |
| High detail, New Zealand | Toitū Te Whenua Land Information New Zealand, New Zealand Coastal LiDAR 1m DEM | CC BY 4.0 |
| High detail, Pacific islands (an estimate, shallow water only) | Digital Earth Pacific, Pacific Community (SPC), satellite-derived bathymetry; contains modified Copernicus Sentinel data 2024 (ESA) | CC BY 4.0 |

## Buoys, beacons and mooring areas (beta layer)

Off by default. Shown only after the user ticks that it is not for navigation. Built from
these free datasets. SeaBathy simplified the government data: positions rounded to about 1 m,
lines simplified to about 15 m, and mark types mapped to IALA region A symbols.

- Navigation aids and public moorings: Transport for NSW (CC BY); WA Department of Transport,
  Navigation Aids DOT-004 and Abrolhos Islands public moorings ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); Vicmap Hydro
  navigation points (CC BY 4.0); Queensland lighthouses (State of Queensland, CC BY 4.0); AMSA
  aids to navigation (CC BY 4.0).
- Mooring areas, anchorages, marinas and some mooring buoys: © OpenStreetMap contributors ([ODbL](https://opendatacommons.org/licenses/odbl/)).

Many marks are missing (most Queensland marks, SA, NT and Tasmania; Victorian marks have no port or starboard type), some are out of date, and some
types are guessed from the data. Not for navigation.

## Marine park zones, reef and island names, boat ramps

Each is off until turned on (Settings, or the chips in the layers panel). Built from
these free datasets:

- Marine park zones, from each authority's own zoning (all Creative Commons Attribution, CC BY):
  Australian Marine Parks zones, Department of Climate Change, Energy, the Environment and Water
  (DCCEEW); Great Barrier Reef Marine Park Zoning, Great Barrier Reef Marine Park Authority;
  Great Barrier Reef Coast, Moreton Bay and Great Sandy marine park zones, Queensland Government;
  NSW Marine Protected Areas, NSW Department of Primary Industries (Fisheries); Marine Park
  Zoning, South Australian Department for Environment and Water; Fisheries Guide fishing
  prohibition orders (closed waters and marine park sanctuary areas), WA Department of Primary
  Industries and Regional Development; Tasmanian Marine Reserves (no-take and restricted take
  zones), the LIST, © State of Tasmania ([CC BY 3.0 AU](https://creativecommons.org/licenses/by/3.0/au/)); and for Victoria, the NT, other
  Tasmanian reserves and WA park outlines, the Collaborative Australian Protected Areas Database
  (CAPAD) 2024, DCCEEW. For WA marine parks with no fishing order (Barrow Island, Montebello
  Islands), the sanctuary zones are the park parts CAPAD lists as IUCN Ia. Each zone is grouped
  by its official zone name: sanctuary, marine national park, preservation, scientific research
  and restricted access zones as no-take; habitat protection, conservation park, buffer,
  recreational use and special purpose zones as limited fishing; the rest as general use.
  Island land is left out. No-take zones are simplified to about 11 m, limited zones to about
  30 m and general use to about 150 m. Zones that apply only part of the year carry their months.
- Reef, island, shoal, bank, rock and seamount names: Composite Gazetteer of Australia,
  Geoscience Australia and the states and territories (CC BY 4.0); Great Barrier Reef Features,
  Great Barrier Reef Marine Park Authority (CC BY 4.0), including reef numbers for unnamed reefs.
  Islands and rocks are kept only in the sea or within about 3 km of the coast, tested against
  Natural Earth 1:10m land and coastline (public domain).
- Boat ramps: © OpenStreetMap contributors ([ODbL](https://opendatacommons.org/licenses/odbl/)), slipways not marked private.

A guide only: zones change, and the official zoning map and rules for each park are the law.
Not for navigation.

## Shipwrecks, artificial reefs, shark gear, fishing closures, NSW seabed reefs

Each is off until turned on in Settings. The first four are built into the app; the NSW reefs are
fetched from the NSW Government's own map service for the area on the chart and kept on the PC.

- Shipwrecks: Australian National Shipwrecks, from the Australasian Underwater Cultural Heritage
  Database, © Commonwealth of Australia (DCCEEW), [CC BY 3.0 AU](https://creativecommons.org/licenses/by/3.0/au/), via IMAS Seamap Australia;
  Shipwrecks (WAM-002), © Western Australian Museum, CC BY 4.0; Shipwrecks, © Government of South
  Australia (Department for Environment and Water), CC BY 4.0. Positions are often approximate. A
  wreck's History link opens its own page at the national database or the WA Museum in your browser.
- Artificial reefs: Artificial reef sites - Queensland, © State of Queensland (Department of the
  Environment, Tourism, Science and Innovation), CC BY 4.0; Artificial Reefs (Narrowneck), City of
  Gold Coast, CC BY 3.0 AU.
- Shark control gear: Queensland Shark Control Program equipment locations (April 2024), © State
  of Queensland, CC BY 4.0. Gear is moved and changed.
- Fishing closures and management areas: Great Barrier Reef Marine Park Special Management Areas
  and Plan of Management no-anchoring areas, © Great Barrier Reef Marine Park Authority, CC BY 4.0;
  Fish habitat areas - Queensland, © State of Queensland, CC BY 4.0; Fisheries Guide - Consolidated
  Notices and Orders (DPIRD-061), WA Department of Primary Industries and Regional Development,
  CC BY 4.0. Rules that bind only commercial fishers are left out, and outlines are simplified. A
  guide only, not the law.
- NSW seabed reefs: NSW seabed reef extent 2023, © State of NSW (NSW Department of Climate Change,
  Energy, the Environment and Water), CC BY 4.0, from mapprod3.environment.nsw.gov.au.

Not for navigation.

## Planning tools

Find structure, the drift planner, Make a chart and the chartplotter export download nothing of
their own: they work on the PC from the depth files and sea conditions already there.

- Find structure follows NOAA's Benthic Terrain Modeler (Walbridge, S., Slocum, N., Pobuda, M. and
  Wright, D. J. (2018), Unified Geomorphological Analysis Workflows with Benthic Terrain Modeler,
  Geosciences 8(3), 94). Its marks are an automatic guess from the depths, and say so.
- Charts you make, and files you export, carry the data of the depth file they came from. Each
  source keeps its own terms above, so keep its credit when you share one.

## Map projections

Contains data from the [EPSG Geodetic Parameter Dataset](https://epsg.org), © International
Association of Oil & Gas Producers (IOGP), used under the EPSG terms of use. A projection the app
doesn't know is looked up once at [epsg.io](https://epsg.io) by its number.

## Not for navigation

SeaBathy and the data it shows are for research, planning, educational, and situational-awareness use only.

They are not official nautical charts.

Do not use SeaBathy or the data it shows as the sole source for navigation, vessel operation, anchoring, route planning, or safety-of-life decisions.

Use official hydrographic charts, local notices to mariners, and appropriate navigation equipment.
