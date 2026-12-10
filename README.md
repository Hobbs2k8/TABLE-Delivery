<div align="center">

# TABLE&nbsp;Route&nbsp;Sheets

**Weekly food-delivery routes for TABLE, Orange County, NC.**<br>
Upload the week's workbook. Get printed sheets, Google Maps links and a route on every driver's phone.

[**Open the app**](https://hobbs2k8.github.io/TABLE-Delivery/) &nbsp;·&nbsp;
[Monday guide](docs/MONDAY-GUIDE.md) &nbsp;·&nbsp;
[New families](docs/NEW-FAMILIES.md) &nbsp;·&nbsp;
[Driver app](docs/DRIVER-APP.md) &nbsp;·&nbsp;
[Try the demo](https://hobbs2k8.github.io/TABLE-Delivery/demo/) &nbsp;·&nbsp;
[Input format](docs/INPUT-FORMAT.md)

<sub>Free · no accounts · no server · no API keys · runs entirely in the browser · family data never leaves the computer</sub>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/this-week-dark.png">
  <img src="docs/images/this-week.png" alt="This week: every route with its day, area, driver, stops, households and bags, with day totals" width="880">
</picture>

</div>

<br>

## What it does

<table>
<tr>
<td width="50%" valign="top">

### Monday, at the desk

- **Reads TABLE's Current Numbers workbook as-is.** The per-route tabs are the stop list; MASTER adds days and family last names. A Routific export works too.
- **This week**: one table of routes (Tue / Wed / Thu / All) with inline driver assignment, bulk print / copy / swap, day totals and a detail panel per route.
- **Printable sheets**: QR code, numbered stops, apt + building labels, regular and special-diet bags, diet notes, language, checkboxes.
- **Google Maps links** per route for texting drivers. Nothing to install.
- **Drivers**: usual routes and days pre-fill each new week. This week's changes never touch a saved preference unless you click *Make usual*. When no route matches a driver's usual one, they get the route most like the one they drove last time (if at least half the stops are the same).
- **Search** (`/` or ⌘K) across routes, addresses, family last names and drivers.

</td>
<td width="50%" valign="top">

### On the road

- **Driver app**: a QR code (or the link in the copied driver message) puts the route on the driver's phone: aerial map, apartment buildings as one marker, hand-off to Google/Apple Maps, works with no signal. [Guide](docs/DRIVER-APP.md)
- **Check-in and delivery photos** *(optional)*: drivers tap Delivered or Problem and photograph the bags at the door. Everything goes to a Google Sheet and Drive folder in TABLE's own account, waits on the phone when there's no signal, and records real route times. [Setup](docs/CHECKIN-SETUP.md)
- **Live** *(with check-in on)*: a big map of the day's routes for TABLE staff. Each route fills in stop by stop as drivers tap, with times, problem notes, photo links and whether the family was told; routes with no tap for 30 minutes are flagged. The driver marker sits at the last stop they marked, not a GPS position. [Guide](docs/CHECKIN-SETUP.md#watching-deliveries-live)
- **Telling families** *(optional, opt-in)*: when a delivery is marked with a photo and the household is on TABLE's **Contacts** tab with a preference, TABLE's account emails them the photo (free) or texts them (paid Twilio). [Details and caveats](docs/DRIVER-APP.md#telling-families-their-food-arrived)

</td>
</tr>
<tr>
<td width="50%" valign="top">

### New families

Preview which route and day a prospective family would get **without adding them to any route**, activate them after the call, and their first delivery is flagged **New family · Welcome packet: [language]** on the printed sheet, the route panel and the driver's phone. [Guide and demo script](docs/NEW-FAMILIES.md)

</td>
<td width="50%" valign="top">

### Apartments and maps

- **Building locating**: set up a complex once and every household in it goes to the right building every week.
- **Shared building pins** *(with check-in on)*: every computer sees the same apartment setup.
- **Address list** *(opt-in)*: remembers every delivery door (street, town, unit; no names), flags new addresses each week, suggests the route where a new household adds the least driving (only when every stop involved has a real map point), and pins single units for good.
- **Makes the routes** when the file has none: start at TABLE, ≤30 bags, <2 hours, no drive back, spread over Tue/Wed/Thu (optionally capped, e.g. 10 stops so each route is one Maps link).
- **Keeps routes the same week to week**: when the next file has no routes, *Keep last week's routes* (the default) leaves every household on its route, same name, day and stop order. Households that left are dropped, new ones go where they add the least driving, and routes now over a limit are flagged, never reshuffled on their own. *Make all routes fresh* re-solves everything.

</td>
</tr>
</table>

<table>
<tr>
<td width="62%" valign="top"><img src="docs/images/new-families.png" alt="New families: previewing a route for an address and the activated-families list"></td>
<td width="38%" valign="top"><img src="docs/images/driver-phone.png" alt="Driver app on a phone: the stop list with a new-family welcome-packet flag"></td>
</tr>
<tr>
<td align="center"><sub>Preview a route, then activate after the call</sub></td>
<td align="center"><sub>The flag on the driver's phone</sub></td>
</tr>
</table>

<p align="center"><img src="docs/images/route-panel.png" alt="A route's detail panel: stops, bags, language, building notes and the new-family flag" width="880"><br><sub>A route's detail panel, with print, Maps link and driver message</sub></p>

<sub>All screenshots use the made-up sample workbook. Retake them with `node scripts/readme-shots.mjs` while `npm run dev` is running.</sub>

<br>

## Privacy

> [!IMPORTANT]
> **Read this before changing anything.** Family data (names, phones, unit numbers) must **never** leave the browser.

| What leaves the browser | Where | Code |
|---|---|---|
| Complex street address (street, city, state, ZIP), once per complex | OpenStreetMap Nominatim | `src/services/geocode.js` |
| A latitude/longitude, once per complex | Overpass API (OSM buildings) | `src/services/buildings.js` |
| Map tile requests | NC OneMap, USGS, OpenStreetMap | `src/services/tiles.js` |
| Household street addresses (street, town), **only** if the coordinator clicks “Find on the map” on the Make routes card and confirms, or **Map this week's routes** on New families | OpenStreetMap Nominatim | `src/services/geocode.js` (`findMany`) |
| A prospective family's street address (street, town, ZIP; no unit, no name), when staff click **Preview route** on New families | OpenStreetMap Nominatim | `src/services/geocode.js` (`findAddress`) |
| Saved complexes, house pins and the address list (street addresses, units, building/door pins, unit rules; no names), **only** when check-in is set up | TABLE's own Apps Script web app (TABLE's Google account) | `src/store/sync.js` |
| From drivers' phones: each tap (route, stop #, street, unit, building, bags, time, optional photo and note; no names) | TABLE's own Apps Script web app | `src/driver/sync.js` |
| A delivery photo (JPEG, about 200 KB, location data removed) | TABLE's Apps Script, then TABLE's Drive folder, and by email to the household if they opted in on the Contacts tab | `src/driver/photo.js`, `src/driver/sync.js`, `apps-script/Code.gs` |
| The Live view's progress request: the check-in key, the week (a Monday) and the day. No names, addresses or routes | TABLE's own Apps Script web app, every 30 s while Live is open and the tab is visible. It answers with that week's taps from the Deliveries tab, never the Contacts tab | `src/services/progress.js` |
| A delivery photo's Drive file id, only when staff click a photo link or turn on photo previews in Live | Google Drive (the photo opens only for a Google account that can see TABLE's photo folder) | `src/services/drivePhotos.js` |
| Households' email addresses and phone numbers | **Nowhere in this repo or the app.** Typed by TABLE staff into the Contacts tab of TABLE's own Google Sheet, read only by `apps-script/Code.gs` | `apps-script/Code.gs` |
| Map tile requests from the driver app | NC OneMap, USGS, OpenStreetMap; the service worker caches them on the phone | `src/services/tiles.js`, `public/driver-sw.js` |

**That's it.** Only files in `src/services/`, `src/store/sync.js` and `src/driver/` (plus the driver app's service worker, `public/driver-sw.js`, which only fetches the app's own files and map tiles) may call `fetch` to another site.

<details>
<summary><b>The rest of the privacy rules</b></summary>

<br>

- **Route making** calls no outside service: drive times are estimated from distance. Ask TABLE before using the household lookup with real families; pinning households by hand (or a file with latitude/longitude) avoids it.
- **The uploaded file** is parsed in the browser. The parsed week (households, diet notes, last names), drivers (names, phones) and assignments are saved in **this browser's localStorage** (`src/store/local.js`) so the app reopens where it was. They are never sent anywhere, and Settings → Clear all data removes them.
- **The address list** is stored in this browser (IndexedDB) once the coordinator clicks **Start the address list**: street, town, ZIP, unit, first/last week seen, reviewed yes/no, and a pin if someone dropped one. Never names, phones, notes or diet details.
- **The route memory** is stored in this browser (IndexedDB settings, `routeMemory`) and in the JSON backup: for each of the last 8 weeks, each route's name, day, stop order as door keys (street, town or ZIP, unit) and the id of the driver who had it. Never names, phones, notes or diet details. It is not sent to TABLE's Apps Script.
- **The demo build** (`src/demo/`) calls `fetch` only for its own sample file and for a made-up Apps Script address that `src/demo/backend.js` answers inside the browser. It is left out of the normal build.
- **Saved complexes and pins** contain street addresses, building pins and unit *rules*, never names.
- **The activated new-families list** (street, unit, town, the route/day staff told the family; no names) is in localStorage too.
- **Printed sheets** carry no household names or phone numbers.
- **A driver's GPS position** is used on the phone and is never sent anywhere.
- **Google Maps links** contain street addresses or building coordinates (never units or names). Google receives those when a driver opens the link, the same as typing the address into Maps.
- **Driver app links** carry the route's stops (number, street, unit, building, bags, a map point, a short building note, each stop's language and the welcome-packet flag) in the URL's `#fragment`, which browsers never send to the web host. Check-in taps don't include language or the flag. Names, phones and delivery notes are never in a link.
- **With check-in set up**, driver links also hold TABLE's web app URL and key, so treat printed sheets like the paper they replace. Because the key is printed, anyone holding a sheet could post to TABLE's Sheet; the script limits what that can do (fixed message text, JPEG only, one message per address per day, only opted-in households) and `newKey` cancels every printed sheet. See [the trade-off](docs/DRIVER-APP.md#a-trade-off-to-know-about).

</details>

<br>

## Quick start

Needs **Node 20+**.

```bash
npm install
npm run dev        # http://localhost:5173
```

Then open **Settings → Sample data** and pick *TABLE workbook*, *Unrouted list* or *Routific export*. All three are made up.

| Command | What it does |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run build` | Production build in `dist/` |
| `npm run dev:demo` | The demo: made-up week, pretend Google Sheet, guided tour ([docs/DEMO.md](docs/DEMO.md)) |
| `npm run build:demo` | The demo as static files in `dist-demo/` |
| `node scripts/make-sample.mjs` | Regenerate the fake sample data |
| `node scripts/make-sample-workbook.mjs` | Rebuild `public/table-sample-workbook.xlsx` |
| `node scripts/readme-shots.mjs` | Retake the README screenshots (needs `npm run dev` + Google Chrome) |
| `npm run walkthrough:shots` | Retake the walkthrough screenshots (same needs) |

### Deploying (free)

- **GitHub Pages** (what the live app uses): Settings → Pages → Source: **GitHub Actions**. `.github/workflows/deploy.yml` tests, builds and publishes on every push to `main`.
- **Vercel**: import the repo; framework "Vite", build `npm run build`, output `dist`.

`vite.config.js` uses `base: './'`, so the build works from any sub-path.

**The demo** is published by the same workflow at [`/demo/`](https://hobbs2k8.github.io/TABLE-Delivery/demo/): the same app with a made-up week, a pretend Google Sheet and a guided click-and-zoom tour. It keeps its own storage, so it never touches the real app's data in the same browser. To host it elsewhere: `npm run build:demo` and serve `dist-demo/`. See [docs/DEMO.md](docs/DEMO.md).

<br>

## Checking a real workbook

[docs/INPUT-FORMAT.md](docs/INPUT-FORMAT.md) lists exactly what the app expects from TABLE's workbook, how that compares with TABLE's real file, and what happens if TABLE changes the layout. **Run this on each new week's file before relying on it:**

```bash
node scripts/reconcile.mjs "2026_Current Numbers 11.9.xlsx"
```

It checks the tabs and columns the app needs, and that every route tab's totals line, the HOUSEHOLDS and ALLCOUNTS tabs, and what the app read all agree. It prints counts only, and exits 1 on any problem.

```bash
node scripts/spot-check.mjs "2026_Current Numbers 11.9.xlsx" "Route 01a,Route 13b,Route 23b"
```

Reads the file the way the app does and compares each named route sheet row by row (stop count, order, regular/special bags, diet notes).

`public/table-sample-workbook.xlsx` is a made-up week in the same layout; `test/tableSample.test.js` reads it back and bends the layout. Real workbooks stay out of git (`.gitignore` blocks `/*.xlsx` and `*Current Numbers*`).

<br>

## Free services and their limits

| Service | Limits | How the app stays inside them |
|---|---|---|
| **Google Maps URLs** | No key. Up to 9 waypoints in the app/desktop, **3 in mobile browsers**, 2,048 characters per URL | 10 stops per link by default (9 waypoints + destination); stops in the same building count once. Long routes split evenly (11 → 6 + 5), never a lone last stop. `lib/mapsLinks.js` |
| **Nominatim** | 1 request/second, results must be cached, no autocomplete | Once per complex, once per new-family preview, and once per household street only when the coordinator clicks *Map this week's routes*. Every answer cached in IndexedDB. Street, town and ZIP only |
| **Overpass** | Low volume; public servers often busy | Cached per complex. 20s timeout, a second server, then "Drop a pin" |
| **Map imagery** | Attribution | NC OneMap (6-inch aerial photos, NC state government), USGS National Map (public domain, outside NC), OpenStreetMap tiles (light use). Attribution shown on every map |

<br>

## For developers

<details>
<summary><b>How it's organized</b></summary>

```
src/
  main.js             app shell: sidebar (This week, Live, New families, Drivers, Settings), top bar, drop-anywhere, shortcuts
  state.js            this week's data, drivers, assignments, new families + recompute()
  lib/                pure logic, no DOM, fully unit-tested
    address.js        unit splitting ("Apt 4B", "#4B", "Bldg 4", "street, 1A, town"), street normalization, keys
    columns.js        column auto-detection, header-row finding, rows → households (child rows grouped, pickups skipped)
    routing.js        the route search (from monocoder77/table-route-packets, unchanged)
    makeRoutes.js     route-making input/output: map points, day balancing, clockwise naming, time estimates
    stableRoutes.js   route memory (past weeks' routes by door key) and keeping last week's routes: insert new
                      households, drop gone ones, flag over-limit / nearly empty routes, driver profiles
    routeWorker.js    runs routing.js (and keeping routes) off the main thread
    parse.js          CSV (PapaParse, UTF-8 or Windows-1252) / Excel (SheetJS) reading
    tableWorkbook.js  TABLE's workbook: per-route sheets as the stop list, MASTER for days/last names, warnings
    newFamilies.js    prospect parsing, route fit, activation, first-delivery flag, welcome-packet text
    drivers.js        usual routes, pre-fill (usual code, then most-like-last-route), swap, promote, double-booking,
                      delivery dates, driver message
    text.js           plural / number helpers
    complexes.js      detect complexes, resolve each stop to building / pin / address
    unitRules.js      unit → building rules (range, starts/ends with, 1xx pattern, one-off, rest)
    routes.js         stop order + grouping complex stops by building
    mapsLinks.js      Google Maps URLs, splitting long routes
    issues.js         map items listed under the top-bar warnings
    checkin.js        driver app link (route + map points packed into the #fragment; v1 and v2), driver events
    geo.js            distance, bearing and "320 ft SW" text for the driver app
    driverRoute.js    driver app logic: next stop, progress, grouping stops into map places, nearest place
    addressBook.js    the address list: door keys, new-this-week check, unit pins, best-route suggestion
    live.js           the Live view: each route's progress from drivers' taps (status, last and next stop, quiet routes, stray taps)
  services/           the ONLY code that talks to the internet (see the privacy table)
  store/
    local.js          localStorage (versioned keys, safe parsing): the week, drivers, assignments, new families, UI prefs
    db.js             IndexedDB: complexes, pins, address list, settings (incl. the route memory), cache
    backup.js         JSON backup export/import + merge (drivers, assignments, preferences, pins, address list,
                      new families, route memory)
  ui/                 week.js (routes table), routePanel.js (detail), liveView.js (Live map), familiesView.js (new families),
                      driversView.js, settingsView.js, routesCard.js (Make routes / Keep last week's routes, change summary),
                      routeMemory.js (saves the memory), columnsView.js (new file layouts), search.js, warnings.js,
                      combobox.js (driver picker), print.js + sheet.js (paper), fileLoad.js, map setup dialogs;
                      tour.js (guided-tour engine); dom.js has html`` (auto-escaping)
  styles/             tokens.css (colors, light/dark), app.css, print.css, live.css, tour.css
  demo/               the demo build only (npm run build:demo): pretend TABLE backend running Code.gs in the browser,
                      demo bar, delivery simulator, tours, sample photos
  driver/             driver.html: the driver app. main.js (screens, router), mapView.js (Leaflet map), outbox.js (routes,
                      taps and photos in IndexedDB on the phone), sync.js (sends the outbox), photo.js (shrinks photos), driver.css
public/               driver.webmanifest, driver-sw.js (offline: app files and map tiles), driver-icon-*.png, sample files
apps-script/Code.gs   the Google Apps Script TABLE pastes into its own Sheet (check-ins, photos, telling families, shared pins,
                      Live reads)
scripts/              reconcile.mjs, spot-check.mjs, sample generators, screenshot scripts
test/                 one test file per lib module + sampleWeek.test.js end-to-end; tableSample.test.js reads the sample
                      workbook (fixtures/tableSample.js); appsScript*.test.js run Code.gs against fake Google services
sample-data/          fake data only. Never commit real family data (.gitignore helps)
docs/                 staff guides (Monday, new families, driver app, check-in setup, input format, demo) and README images
```

</details>

<details>
<summary><b>Data flow</b></summary>

```
file → readRouteFile → detectColumns (or remembered mapping) → rowsToStops
     → [Make routes: routingGroups → build → assignmentsFrom,
        or Keep last week's routes: pickSource → keepRoutes]
     → resolveStops (complexes + pins) → flag new families → buildRoutes → splitRouteLinks → screens
```

`recompute()` in `state.js` re-runs the last steps whenever a complex, pin, route assignment, new family or setting changes. After any change to the week's routes or drivers, `ui/routeMemory.js` saves a snapshot (name, day, door keys in stop order, driver id) to the route memory.

</details>

<details>
<summary><b>TABLE's workbook (MASTER sheet)</b></summary>

<br>

The per-route tabs (`Route 01a` … `Route 24b`) are the stop list; the full layout is in [docs/INPUT-FORMAT.md](docs/INPUT-FORMAT.md). MASTER, one row per child, supplies:

| Column | Becomes |
|---|---|
| Food Location: Delivery Locations Name | The route. Blank cells take the route above. **TABLE Pickup** is skipped. Missing → Make routes |
| Food Location: Drop-off Day | Delivery day ("01-Tues" → Tuesday); routes are made within each day |
| Stop # | Stop order (a household's kids are 3, 3.1, 3.2…) |
| Program | "Marketplace Pick Up" households are skipped |
| Mailing Address | The stop; "street, **unit**, town" reads the middle part as the unit; NC is added for maps |
| one row per child | Bags (one per child) |
| NeedsLabel / PrefLabel | Special-diet bags / diet notes |
| Household: Primary Language Spoken at Home | Language on the sheet |
| Delivery Notes | Notes (shown once per household) |

Importer rules and the route search were ported from **monocoder77/table-route-packets**, which checked them against TABLE's real workbook (its README: bag totals and stop order matched 532 of 533 paper stops). `sample-data/table-master-sample.xlsx` is that project's fake sample in the same shape.

</details>

<details>
<summary><b>Apartment model</b></summary>

```js
complex = {
  id, name, schemaVersion, createdAt, updatedAt,
  addresses: [{ key: '400 SYCAMORE RIDGE LN|27510', street, city, state, zip }],
  center: { lat, lng },
  buildings: [{ id, label: 'Building C', lat, lng, note, osmId }],
  rules: [{ id, type: 'pattern', value: '1xx', buildingId }],   // see unitRules.js
  siteMap: { url } | { image: dataURL } | null,
}
```

Rule order: one-off units → "Bldg X" text in the address matching a building label → ranges → starts/ends/patterns → "every other unit". Two same-level rules sending a unit to different buildings are flagged as a conflict.

A stop resolves to `place.kind` = `building` | `pin` | `address`, and `place.status` = `ok` | `unmatched` (complex known, unit not covered) | `not-set-up`. Anything not `ok` shows in "Needs attention" and falls back to the street address.

</details>

<details>
<summary><b>Moving to shared storage later</b></summary>

<br>

`store/local.js` holds everything people edit weekly (drivers, usual routes, this week's assignments, the parsed week, new families) behind `load / save / loadDrivers / saveDrivers / loadAssignments / saveAssignments / loadWeek / saveWeek / loadFamilies / saveFamilies`. `store/db.js` exposes `list / get / put / remove / putMany` per collection for pins and complexes. To share data between computers, write the same functions against a backend and swap the import. `backup.js`'s `mergeRecords` (newest `updatedAt` wins) is the sync rule.

</details>

<details>
<summary><b>Picture walkthrough</b></summary>

<br>

[walkthrough.html](https://hobbs2k8.github.io/TABLE-Delivery/walkthrough.html) ([source](public/walkthrough.html)) still shows the earlier wizard layout. Retake its screenshots with `npm run walkthrough:shots` after updating `scripts/walkthrough-shots.mjs` for the new screens.

</details>

<br>

## Known limits

- **Storage is per browser.** The week, drivers, assignments and new families live in localStorage; export a backup to move them. Without check-in, pins are per browser too (the app reminds you to back up after changes). With check-in they sync through TABLE's Google account, and the most recently saved version of a complex wins.
- **Offline**: map tiles and OSM outlines need internet; everything else works once loaded.
- **Keeping routes week to week**: the route memory is per browser, like drivers (not synced through check-in); export a backup to move it. The first week has nothing to keep, so routes are made fresh. It only applies when the file has no routes; when TABLE's file assigns routes, those are used as they are. Households are matched by door (street, town, unit), so a changed address or unit counts as a new household. Kept routes keep their stop order even if a fresh solve would be shorter; use *Make all routes fresh* or *Rebuild this route* to re-optimize. A driver is filled in from their last route only when their saved usual route matches nothing this week; otherwise it is only suggested.
- **Moving a stop by hand**: "Move to another route" under any stop in the route panel puts it where it adds the least driving.
- **The 30-bag / 2-hour warnings** apply to routes the app makes, not routes that come in the file.
- **New families** are matched to a stop by door (street, unit, town). When two families share the exact same address and unit, both stops are flagged; see [docs/NEW-FAMILIES.md](docs/NEW-FAMILIES.md).
- **Not ported yet** from table-route-packets: "best stop order" for one route.
- **Driver app**: only stops with a map point (a set-up building, a house pin, file coordinates, or a household lookup the coordinator chose) are on the map; the rest use the list and Directions. No in-app turn-by-turn. The screens are covered by throwaway browser scripts, not committed tests, and it has not been tried on real phones, cameras or GPS. iPhone Home Screen installs get separate storage from Safari, so the app does not suggest them.
- **Telling families**: email is free but capped by Google (about 100 a day on a consumer account, 1,500 on Workspace). Text needs Twilio, carrier registration and consent, and sends no photo. Consent is TABLE's job: nobody is messaged unless their Contacts row says so.
- **Live**: progress is per tap, not GPS. A route only moves when its driver taps, and taps made with no signal arrive later, so a "quiet" route may just be out of signal. Each staff computer needs this week's file loaded and check-in connected; taps for a route that isn't in the file are listed separately. It reads the sheet's 3,000 most recent taps, asks every 30 seconds only while open and visible, and backs off when the sheet doesn't answer. Photos open only for a Google account that can see TABLE's photo folder. TABLE must paste the new `Code.gs` and deploy a new version before Live works.
- **Later**: pull from Salesforce instead of the Excel macro, checking time estimates against the Started/Finished times drivers record.

<br>

<div align="center"><sub>Built for TABLE's volunteers. Made-up data only in this repo.</sub></div>
