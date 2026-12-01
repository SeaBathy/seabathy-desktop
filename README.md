<h1 align="center">SeaBathy Desktop</h1>

<p align="center"><b>Plan your trips on the big screen.</b><br>
Your depth maps in 3D, tides, sea conditions and route planning, for Windows. Works anywhere in the world.</p>

<p align="center">
  <img alt="Version 1.1.7" src="https://img.shields.io/badge/version-1.1.7-0f766e">
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?logo=windows&logoColor=white">
  <img alt="Portable, no install" src="https://img.shields.io/badge/install-none%20(portable)-success">
  <img alt="GPL-3.0 licence" src="https://img.shields.io/badge/licence-GPL--3.0-blue">
  <img alt="Not for navigation" src="https://img.shields.io/badge/not%20for-navigation-critical">
</p>

<p align="center"><img src="screenshots/3d.jpg" width="860" alt="Hardy Reef and Heart Reef on the Great Barrier Reef in 3D, coloured by depth at 10x height, with the 3D settings panel"></p>

SeaBathy Desktop is the [SeaBathy](https://github.com/SeaBathy/seabathy-android) Android
app for Windows: the same chart, survey colours, 3D view, offline maps, sea conditions,
tides, waypoints and route planning, laid out the same way. Open your depth surveys, spin
the seabed around in 3D with satellite imagery on top, and plan routes that show the least
depth on every leg. One portable exe: no install, no account, no tracking.

> **Not for navigation.** SeaBathy is not a nautical chart and must not be used for navigation.
> Its data comes from public sources and can be wrong or out of date. Use official charts and
> proper navigation equipment. See the [terms of use](https://seabathy.com/terms).

**New here?** The [how-to guide](https://seabathy.com/guide) shows the whole path in a few minutes: get a free depth file with BathyPicker, open it on your phone or PC, and put it on your chartplotter with AT5 Chart Maker.

## Contents

- [Highlights](#highlights)
- [Screenshots](#screenshots)
- [Download and run](#download-and-run)
- [How to](#how-to)
- [All features](#all-features)
- [Privacy](#privacy)
- [Credits and licence](#credits-and-licence)

## Highlights

| | |
|---|---|
| 🗺️ **Your surveys, sharp** | Open GeoTIFF depth surveys (or drag them onto the window), coloured with the phone's palettes and relief shading, sharp to the file's full resolution. |
| 🏝️ **3D seabed** | Any depth layer in 3D, with the height exaggerated from 0.5× to 100× so reefs and drop-offs stand out, satellite or your offline maps draped over it, contours, profiles and a sharper map as you zoom in. |
| 🧭 **Route planning** | Click points on the chart for distance, time, ETA and fuel, with the least survey depth on every leg against your draft. |
| 🌊 **Free depths anywhere** | Download seabed depths for the area on screen, anywhere in the world (GMRT). |
| 🌡️ **Tides and sea conditions** | Tide charts, wind, waves, swell, currents, sea temperature and more, saved for offline use, in the units you choose. |
| 📶 **Works offline** | Save satellite maps for any area as MBTiles, and take them to the phone app too. |

## Screenshots

| | |
|:---:|:---:|
| <img src="screenshots/3d-satellite.jpg" width="420"><br>**Satellite on the 3D seabed**: Hardy Reef from Sentinel-2 | <img src="screenshots/3d-reefs.jpg" width="420"><br>**Reefs in 3D**: Hardy Reef at 10 m, from a low angle |
| <img src="screenshots/chart.jpg" width="420"><br>**Your survey on the chart**, with the depth at the crosshair | <img src="screenshots/colours.jpg" width="420"><br>**Depth colours**: palettes, presets and your own range |
| <img src="screenshots/route.jpg" width="420"><br>**Route planning**: bearing, distance, time and least depth per leg | |

### Vertical exaggeration

Hardy Reef and Heart Reef on the Great Barrier Reef, a 10 m survey made with
[BathyPicker](https://github.com/SeaBathy/BathyPicker). Exaggerating the height makes
every reef wall, channel and bommie stand out; the satellite picture is draped over the
same terrain.

| 10× | 100× |
|:---:|:---:|
| <img src="screenshots/3d-depth-10x.jpg" width="420"><br>Depth colours at 10× | <img src="screenshots/3d-depth-100x.jpg" width="420"><br>Depth colours at 100× |
| <img src="screenshots/3d-satellite-10x.jpg" width="420"><br>Satellite at 10× | <img src="screenshots/3d-satellite-100x.jpg" width="420"><br>Satellite at 100× |
| <img src="screenshots/3d-reef-closeup.jpg" width="420"><br>**Zoomed into the reef** at 10×: the satellite stays sharp up close | <img src="screenshots/3d-reef-closeup-30x.jpg" width="420"><br>The same view at 30×: the reef wall drops away into the channel |

## Download and run

1. Download **[`SeaBathy-Desktop-1.1.7.exe`](https://github.com/SeaBathy/seabathy-desktop/releases/download/v1.1.7/SeaBathy-Desktop-1.1.7.exe)** (or from
   the Releases page).
2. Double-click it. There's nothing to install.
3. The first time, Windows may say *"Windows protected your PC"*, because the exe isn't
   signed by a big company. Click **More info**, then **Run anyway**.

Runs on 64-bit Windows 10 and 11. Your settings, waypoints and routes are kept in
`%APPDATA%\SeaBathy Desktop`.

## How to

<details>
<summary><b>Open a depth survey or chart</b></summary>

Drag a `.tif` GeoTIFF or `.mbtiles` chart onto the window, or use **☰ → Settings → Load
GeoTIFF / Load MBTiles**. The map flies to it. In the layer list, **Colours** sets the
palette and depth range; the presets (reef and shallows, inshore, coastal, offshore) are a
quick start.

For Australian waters, [BathyPicker](https://github.com/SeaBathy/BathyPicker) makes a
high-detail GeoTIFF of any area.
</details>

<details>
<summary><b>See the seabed in 3D</b></summary>

Click **3D view** on a depth layer. Drag to rotate, right-drag to pan, scroll to zoom.
`F` fits, `T` looks from the top, `5` goes back to 45°. In the panel:

- **Vertical exaggeration** from 1:1 up to 100× makes reefs and drop-offs stand out: drag the slider, or use the 1:1, Auto, 10× and 50× buttons.
- **Map on the terrain**: depth colours, Sentinel-2 satellite, your offline packs or your own map
  link, with a blend slider. *Save this area offline* downloads the map under the 3D view.
- **Depth range** with *Isolate & zoom* shows one band at full detail.
- **Contours**, **sun and shadows**, and **profiles** (Alt+drag).
</details>

<details>
<summary><b>Plan a route</b></summary>

Click the route tool, then click the chart (or waypoints) to add points. **Legs** lists each
leg's bearing, distance, time, fuel and the least survey depth against your draft plus safety
margin. Save, reverse, rename, and export as GPX. `Backspace` takes back the last point.
</details>

<details>
<summary><b>Waypoints and GPX</b></summary>

Click the **Waypoint tool**, then click the chart where the mark goes, and give it a name, icon,
colour and notes. **☰ → Settings → Import GPX, KML or KMZ** reads waypoints and routes from a chartplotter, Google Earth,
the phone app or another program; **Export waypoints and route** saves yours as GPX for the phone
or plotter.
</details>

<details>
<summary><b>Marine park zones, reef names and boat ramps</b></summary>

Use the **Zones**, **Names** and **Ramps** switches at the top of the side panel (or Settings).
Zones cover every Australian marine park, from each authority's official zoning: no-take in
green, limited fishing in yellow, general use in blue; show all or only the no-take ones, and
click a zone for its official name and what's allowed. A guide
only: the official zoning map is the law.
</details>

<details>
<summary><b>Backup and restore</b></summary>

**Settings** → **Backup and restore** saves your waypoints, routes, tracks and settings in one
file, the same format as the phone app's. Turn on the daily backup and pick a folder (a OneDrive
or Google Drive folder works) to keep the newest five there.
</details>

<details>
<summary><b>Save maps for offline use</b></summary>

Move the map to the area and use **Offline maps → Download the area on screen**. Files go to
`Documents\SeaBathy\OfflineDownloads` as MBTiles, which the phone app opens too. The built-in
satellite map is Sentinel-2 cloudless by EOX, free for non-commercial use under CC BY-NC-SA 4.0
with its credit. SeaBathy saves only small areas of it (up to 30,000 tiles each) for personal
offline use, at a gentle pace.
</details>

<details>
<summary><b>Sharper satellite pictures</b></summary>

The built-in satellite map is free Sentinel-2 imagery, about 10 m per pixel: good for reefs,
sand and channels, but soft up close. For more detail you can add any online satellite map
that gives an XYZ tile link (a web address with `{z}`, `{x}` and `{y}` in it) under
**Settings → Online map layers → Your own tile link**. Some providers have sub-metre imagery of most
coastlines. Those services are run by their owners under their own terms, which usually limit
how they may be used and whether they may be saved offline, so check before you save one. SeaBathy shows the provider's credit with any map you add and can save any
of them offline: what you add and download, and keeping to each provider's terms, is up to you.
If a server refuses downloads, SeaBathy stops rather than keep asking, and suggests a service
that gives you your own key.
</details>

<details>
<summary><b>Tides and sea conditions</b></summary>

Click the **Tides** chip to search a place and see the chart for the next day and a half,
then save months ahead. Click **Sea conditions** to download a spot or area and show wind,
current, waves, swell, sea temperature, temperature breaks, chlorophyll, sea level, salinity or
the temperature at a depth you choose, with flow lines and a time slider. The values box shows
surface readings, the temperature at your chosen depth, then salinity and sea level; click a line
to show that layer. Units are in the route and boat settings.
</details>

## All features

<details>
<summary><b>Chart and surveys</b></summary>

- Dark and street basemaps (OpenFreeMap), your own XYZ basemap or none; an offline fallback
- GeoTIFF depth surveys and imagery, sharp to full resolution as you zoom in; big files read in windows, internal overviews used
- MBTiles charts (raster or contour vector) and online XYZ layers, with order, opacity, visibility and quality
- Depth at the crosshair as you pan; seven palettes, depth range by hand or auto-fit, relief shading
</details>

<details>
<summary><b>3D</b></summary>

- Camera presets, compass directions, exaggeration 0.5–100×
- Depth range with Isolate & zoom at full resolution, contour lines and labels
- Sentinel-2 satellite, offline MBTiles and your own map links on the terrain, with a blend slider
- Sharper map as you zoom in; save the 3D area's map offline
- Sun and shadows, sea surface, depth profiles
</details>

<details>
<summary><b>Planning and data</b></summary>

- Waypoints with names, icons, colours, notes, coordinate entry (DDM / DMS / DD) and search
- Routes with distance, time, ETA, fuel, and per-leg bearing and least depth against draft plus margin
- Boat and units: distance, speed, depth, fuel, tide height, wind (incl. Beaufort), waves, current, °C or °F
- GPX import and export of waypoints and routes
- Free seabed depths anywhere (GMRT); NASA's daily true colour picture; a latitude and longitude grid
- Tides with highs, lows, night and heights above LAT, saved offline
- Sea conditions worldwide, saved offline, with flow lines, a time slider and values at the crosshair; temperature at a depth you choose (10 to 300 m)
</details>

The parts of the phone app that need the boat's GPS (follow me, tracks, navigating a route,
anchor and depth alarms) are left out of the desktop version.

## Privacy

SeaBathy Desktop has no accounts, ads or analytics, and sends nothing to this project. When
you use an online map or data service, your PC asks that service directly, so it sees your
IP address and the area you asked for. Surveys, waypoints and routes stay on your PC. The
debug log is only shared if you share it.

**Offline downloads:** the built-in satellite map is Sentinel-2 cloudless by EOX, free for
non-commercial use under CC BY-NC-SA 4.0 with its credit; SeaBathy saves only small areas of it
for personal offline use, at a gentle pace. You can also download from any other map or link; that's your choice and your
responsibility under that provider's terms. Nothing is hosted or redistributed by this
project.

## Credits and licence

- **Code:** GNU GPL-3.0, see [LICENSE](LICENSE): free to use, change and share; anyone who shares a copy or a changed version must keep it free and open source under the same licence.
- **Libraries:** [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Full licence texts are in the app under Settings → Licences and credits.
- **Maps and data:** each map's credit is shown on screen while it's shown. Every source, its credit and its terms: [DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md).
- **Building from source and testing:** [DEVELOPMENT.md](DEVELOPMENT.md).
- **Changes:** [CHANGELOG.md](CHANGELOG.md).

Also from SeaBathy: the [Android app](https://github.com/SeaBathy/seabathy-android),
[BathyPicker](https://github.com/SeaBathy/BathyPicker) and
[AT5 Chart Maker](https://github.com/SeaBathy/AT5-Chart-Maker).

Screenshots use IMAS bathymetry (CC BY 4.0) of Hardy and Heart Reefs made with BathyPicker, and
Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0).
