# TABLE Route Sheets

A free web app for TABLE's weekly food deliveries (Orange County, NC). The volunteer coordinator uploads the week's route file and gets:

- reads TABLE's **Current Numbers** workbook as-is (the per-route sheets are the stop list; MASTER adds days and family last names) or a Routific export
- **This week**: one table of routes (Tue / Wed / Thu / All) with inline driver assignment, bulk print / copy / swap, day totals, and a detail panel per route
- **New families**: preview which route and day a prospective family would get without adding them to any route, activate them after the call, and their first delivery is flagged "New family · Welcome packet: [language]" on the printed sheet, the route panel and the driver's phone. Guide and demo script: [docs/NEW-FAMILIES.md](docs/NEW-FAMILIES.md)
- **Drivers**: saved usual routes and days pre-fill each new week; this week's changes never touch a saved preference unless you click *Make usual*. When no route matches a driver's usual one (TABLE renamed routes, or they were made fresh), the driver gets the route most like the one they drove last time if at least half the stops are the same ("Most like Sam's last route: 8 of 10 stops the same"); below that it is only suggested in the driver picker. The Drivers view shows when each driver last drove
- global search (`/` or ⌘K): routes, addresses, family last names, drivers
- **makes the routes** when the file has none: start at TABLE, ≤30 bags, <2 hours, no drive back, spread over Tue/Wed/Thu (optional: most stops per route, e.g. 10 so each route is one Maps link)
- **keeps routes the same week to week**: the app remembers each week's routes by door (street, town, unit; no names). When the next file has no routes, **Keep last week's routes** (the default) leaves every household on its route, same name, day and stop order; households that left are dropped, new ones go where they add the least driving within the limits, and only households that fit nowhere get new routes (with numbers no earlier week used). A household the file moves to another day moves to a route on that day. Routes now over a limit, or left nearly empty, are flagged with *Rebuild this route* / *Move them to …*, never reshuffled on their own. A short summary lists what changed per route ("+2 new, -1 gone"). **Make all routes fresh** re-solves everything, as before
- a printable sheet per route (QR codes, numbered stops, apt + building labels, regular/special-diet bags, diet notes, language, checkboxes)
- Google Maps links per route for texting drivers (no app to install)
- **apartment building locating**: set up a complex once, and every household in it is routed to the right building every week
- **driver app**: a QR code (and a link in the copied driver message) puts the route on the driver's phone. It shows the stops on an aerial map with apartment buildings as one marker, hands the next stop to Google/Apple Maps for directions, and works with no signal. Guide: [docs/DRIVER-APP.md](docs/DRIVER-APP.md)
- **driver check-in and delivery photos** (optional): drivers tap Delivered or Problem and photograph the bags at the door. Taps and photos go to a Google Sheet and Drive folder in TABLE's own Google account, wait on the phone when there's no signal, and record real route times. Setup: [docs/CHECKIN-SETUP.md](docs/CHECKIN-SETUP.md)
- **Live** (with check-in on): a big map of the day's routes for TABLE staff. Each route fills in stop by stop as drivers tap Delivered or Problem, with times, problem notes, photo links and whether the family was told; routes with no tap for 30 minutes are flagged. The driver marker sits at the **last stop the driver marked**, not at a GPS position. Guide: [docs/CHECKIN-SETUP.md](docs/CHECKIN-SETUP.md#watching-deliveries-live)
- **telling families** (optional, opt-in): when a delivery is marked delivered with a photo and the household is on TABLE's own **Contacts** tab with a delivery-update preference, TABLE's Google account emails them the photo (free) or texts them (needs a paid Twilio account). Details and caveats: [docs/DRIVER-APP.md](docs/DRIVER-APP.md#telling-families-their-food-arrived)
- **shared building pins** (with check-in on): every computer sees the same apartment setup
- **address list** (opt-in): remembers every delivery door (street, town, unit; no names). Each week it flags new addresses for review, suggests the route where a new household adds the least driving (only when every stop involved has a real map point), and lets you pin a single apartment unit once for good

No accounts, no server, no API keys. Runs entirely in the browser.

**Live app:** https://hobbs2k8.github.io/TABLE-Delivery/
**Picture walkthrough:** https://hobbs2k8.github.io/TABLE-Delivery/walkthrough.html ([source](public/walkthrough.html)). Note: it still shows the earlier wizard layout; retake the screenshots with `npm run walkthrough:shots` after updating the script for the new screens.
Staff instructions: **[docs/MONDAY-GUIDE.md](docs/MONDAY-GUIDE.md)**.
**Demo for testers:** the same app with a made-up week, a pretend Google Sheet and a guided click-and-zoom tour, at https://hobbs2k8.github.io/TABLE-Delivery/demo/. Nothing is sent to anyone. See **[docs/DEMO.md](docs/DEMO.md)**.

---

## Privacy rules (read before changing anything)

Family data (names, phones, unit numbers) must **never** leave the browser.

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

Route making itself calls no outside service: drive times are estimated from distance. Ask TABLE before using the household lookup with real families; pinning households by hand (or a file with latitude/longitude) avoids it.

The address list is stored in this browser (IndexedDB) once the coordinator clicks **Start the address list**: street, town, ZIP, unit, first/last week seen, reviewed yes/no, and a pin if someone dropped one. Never names, phones, notes or diet details.

The route memory is stored in this browser (IndexedDB settings, `routeMemory`) and in the JSON backup: for each of the last 8 delivery weeks, the file name and each route's name, day, stop order as door keys (street, town or ZIP, unit) and the id of the driver who had it. Never names, phones, notes or diet details. It is not sent to TABLE's Apps Script.

That's it. Only files in `src/services/`, `src/store/sync.js` and `src/driver/` (plus the driver app's service worker, `public/driver-sw.js`, which only fetches the app's own files and map tiles) may call `fetch` to another site. The demo build (`src/demo/`, see [docs/DEMO.md](docs/DEMO.md)) calls `fetch` only for its own sample file and for the made-up Apps Script address, which `src/demo/backend.js` answers inside the browser; it is left out of the normal build. A driver's GPS position is used on the phone and is never sent anywhere. The uploaded file is parsed in the browser. The parsed week (households, diet notes, last names), drivers (names, phones) and assignments are saved in **this browser's localStorage** (`src/store/local.js`) so the app reopens where it was; they are never sent anywhere, and Settings → Clear all data removes them. Saved complexes/pins contain street addresses, building pins and unit *rules*, never names. Printed sheets carry no household names or phone numbers. The activated new-families list (street, unit, town, the route/day staff told the family; no names) is in localStorage too. The driver link carries each stop's language and the welcome-packet flag in its #fragment, which browsers never send to the web host; check-in taps don't include them.

Driver links contain street addresses or building coordinates (never units or names). Google receives those when a driver opens the link, the same as typing the address into Maps.

Driver app links carry the route's stops (number, street, unit, building, bags, a map point and a short building note) in the URL's `#fragment`, which browsers never send to the web host. With check-in set up they also hold TABLE's web app URL and key, so treat printed sheets like the paper they replace. Names, phones and delivery notes are never in a link. Because the key is printed, anyone holding a sheet could post to TABLE's Sheet; the script limits what that can do (fixed message text, JPEG only, one message per address per day, only opted-in households) and `newKey` cancels every printed sheet. See [docs/DRIVER-APP.md](docs/DRIVER-APP.md#a-trade-off-to-know-about).

## Setup

Needs Node 20+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # production build in dist/
npm run dev:demo   # the demo (made-up week, pretend Google Sheet, guided tour); see docs/DEMO.md
npm run build:demo # the demo as static files in dist-demo/
node scripts/make-sample.mjs   # regenerate the fake sample data
npm run walkthrough:shots      # retake walkthrough screenshots (needs `npm run dev` running + Google Chrome)
```

Try it with **"Try it with made-up sample data"** on the upload page, or upload `sample-data/monday-macro.xlsx`.

## Deploying (free)

**GitHub Pages (recommended):** push to a GitHub repo, then Settings → Pages → Source: **GitHub Actions**. `.github/workflows/deploy.yml` tests, builds and publishes on every push to `main`.

**Vercel:** import the repo; framework "Vite", build `npm run build`, output `dist`.

`vite.config.js` uses `base: './'` so the build works from any sub-path.

**The demo** is published by the same workflow at `/demo/` (https://hobbs2k8.github.io/TABLE-Delivery/demo/). It keeps its own storage, so it never touches the real app's data in the same browser. To host it elsewhere: `npm run build:demo` and serve `dist-demo/`.

## How it's organized

```
src/
  main.js             app shell: sidebar (This week, Live, Drivers, Settings), top bar, drop-anywhere, keyboard shortcuts
  state.js            this week's data, drivers, assignments + recompute()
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
  services/           the ONLY code that talks to the internet (see table above)
  store/
    local.js          localStorage (versioned keys, safe parsing): the week, drivers, assignments, UI prefs
    db.js             IndexedDB: complexes, pins, address list, settings (incl. the route memory), cache
    backup.js         JSON backup export/import + merge (drivers, assignments, preferences, pins, address list,
                      route memory)
  ui/                 week.js (routes table), routePanel.js (detail), liveView.js (Live map), driversView.js, settingsView.js,
                      routesCard.js (Make routes / Keep last week's routes, change summary), routeMemory.js (saves the memory),
                      columnsView.js (new file layouts), search.js, warnings.js, combobox.js (driver picker),
                      print.js + sheet.js (paper), fileLoad.js, map setup dialogs; dom.js has html`` (auto-escaping)
  styles/             tokens.css (colors, light/dark), app.css, print.css, live.css, tour.css
  demo/               the demo build only (npm run build:demo): pretend TABLE backend running Code.gs in the browser,
                      demo bar, delivery simulator, tours, sample photos. ui/tour.js is the guided-tour engine
  driver/             driver.html: the driver app. main.js (screens, router), mapView.js (Leaflet map), outbox.js (routes, taps
                      and photos in IndexedDB on the phone), sync.js (sends the outbox), photo.js (shrinks photos), driver.css
public/               driver.webmanifest, driver-sw.js (offline: app files and map tiles), driver-icon-*.png
apps-script/Code.gs   the Google Apps Script TABLE pastes into its own Sheet (check-ins, photos, telling families, shared pins, Live reads)
test/                 one test file per lib module + sampleWeek.test.js end-to-end; appsScript.test.js and appsScriptNotify.test.js
                      and appsScriptProgress.test.js run Code.gs against fake Google services (test/helpers/fakeGoogle.js)
sample-data/          fake data only. Never commit real family data (.gitignore helps)
```

### Data flow

`file → readRouteFile → detectColumns (or remembered mapping) → rowsToStops → [Make routes: routingGroups → build → assignmentsFrom, or Keep last week's routes: pickSource → keepRoutes] → resolveStops (complexes + pins) → buildRoutes → splitRouteLinks → screens`

After any change to the week's routes or drivers, `ui/routeMemory.js` saves a snapshot of the routes (name, day, door keys in stop order, driver id) to the route memory.

`recompute()` in `state.js` re-runs the last steps whenever a complex, pin, route assignment or setting changes.

### TABLE's workbook (MASTER sheet)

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

### Apartment model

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

### Moving to shared storage later

`store/local.js` holds everything people edit weekly (drivers, usual routes, this week's assignments, the parsed week) behind `load / save / loadDrivers / saveDrivers / loadAssignments / saveAssignments / loadWeek / saveWeek`. `store/db.js` exposes `list / get / put / remove / putMany` per collection for pins and complexes. To share data between computers, write the same functions against a backend and swap the import. `backup.js`'s `mergeRecords` (newest `updatedAt` wins) is the sync rule.

### Checking a real workbook

[docs/INPUT-FORMAT.md](docs/INPUT-FORMAT.md) lists exactly what the app expects from TABLE's workbook, how that compares with TABLE's real file, and what happens if TABLE changes the layout. Run this on each new week's file before relying on it. It checks the tabs and columns the app needs, and that every route tab's totals line, the HOUSEHOLDS and ALLCOUNTS tabs, and what the app read agree. It prints counts only:

```bash
node scripts/reconcile.mjs "2026_Current Numbers 11.9.xlsx"
```

`public/table-sample-workbook.xlsx` is a made-up week in the same layout. Rebuild it with `node scripts/make-sample-workbook.mjs`. `test/tableSample.test.js` reads it back and bends the layout.

```bash
node scripts/spot-check.mjs "2026_Current Numbers 11.9.xlsx" "Route 01a,Route 13b,Route 23b"
```

Reads the file the way the app does and compares each named route sheet row by row (stop count, order, regular/special bags, diet notes). Real workbooks stay out of git (`.gitignore` blocks `/*.xlsx` and `*Current Numbers*`).

## Free services and their rules

- **Google Maps URLs**: no key needed. Up to 9 waypoints in the app/desktop, **3 in mobile browsers**, 2,048 characters per URL. Default 10 stops per link (9 waypoints + destination); stops in the same building count once. Long routes split into even parts (11 → 6 + 5), never a lone last stop. See `lib/mapsLinks.js`.
- **Nominatim**: max 1 request/second, results must be cached, no autocomplete. We look up once per complex, once per new-family preview, and (only when the coordinator clicks *Map this week's routes*) once per household street address, and cache every answer in IndexedDB. Street, town and ZIP only.
- **Overpass**: low volume, cached per complex. Public servers are often busy; we time out after 20s, try a second server, and fall back to "Drop a pin".
- **NC OneMap imagery** (6-inch aerial photos, NC state government), **USGS National Map imagery** (public domain, outside NC), **OpenStreetMap tiles** (light use, attribution). Attribution is shown on every map.

## Known limits / next steps

- Without check-in set up, pins are per browser. Back up! (The app reminds you after changes.) With it, they sync through TABLE's Google account; the most recently saved version of a complex wins.
- Map tiles and OSM outlines need internet; everything else works offline once loaded.
- The week, drivers and assignments are per browser (localStorage). Export a backup to move them.
- Keeping routes week to week: the route memory is per browser, like drivers (not synced through check-in); export and import a backup to move it. The first week has nothing to keep, so routes are made fresh. It only applies when the file has no routes: when TABLE's own file assigns households to routes, those routes are used as they are, and if TABLE moves households between routes the app can't hold them in place. Households are matched by door (street, town, unit), so a changed address or unit counts as a new household. Kept routes keep their stop order even if a fresh solve would be shorter; use *Make all routes fresh* (or *Rebuild this route*) to re-optimize. A driver is filled in from their last route only when they have a saved usual route that matches nothing this week; drivers without one are only suggested. Route numbers from made routes ("Tue 03") match a usual route "03" on any day unless the driver's usual days are set (unchanged from before).
- Moving a stop by hand: "Move to another route" under any stop in the route panel. It goes where it adds the least driving.
- The 30-bag / 2-hour limit warnings apply to routes the app makes, not routes that come in the file.
- Not ported yet from table-route-packets: "best stop order" for one route, the newly-active families list (welcome packets), and "plan a new family".
- Driver app: only stops with a map point (a set-up building, a house pin, file coordinates, or a household lookup the coordinator chose) are on the map; the rest use the list and Directions. There is no in-app turn-by-turn. The screens are covered by throwaway browser scripts, not committed tests, and it has not been tried on real phones, cameras or GPS. iPhone Home Screen installs get separate storage from Safari, so the app does not suggest them.
- Telling families: email is free but capped by Google (about 100 a day on a consumer account, 1,500 on Workspace); text needs Twilio, carrier registration and consent, and sends no photo. Consent is TABLE's job: nobody is messaged unless their Contacts row says so.
- Live: progress is per tap, not GPS. A route only moves when its driver taps, and taps made with no signal arrive when the phone gets signal again, so a "quiet" route may just be out of signal. Each staff computer needs this week's file loaded and check-in connected; routes come from that file, so taps for a route that isn't in it are listed separately, not drawn. It reads the sheet's 3,000 most recent taps. Apps Script has daily limits, so Live asks every 30 seconds only while it is open and the tab is visible, and backs off when the sheet doesn't answer. Photos and previews open only for someone signed in to a Google account that can see TABLE's photo folder. TABLE must paste the new `Code.gs` and deploy a new version before Live works.
- Later phases this design leaves room for: pull from Salesforce instead of the Excel macro, checking time estimates against the Started/Finished times drivers record.
