# TABLE Route Sheets

A free web app for TABLE's weekly food deliveries (Orange County, NC). The volunteer coordinator uploads the week's route file and gets:

- reads TABLE's **Current Numbers** workbook as-is (the per-route sheets are the stop list; MASTER adds days and family last names) or a Routific export
- **This week**: one table of routes (Tue / Wed / Thu / All) with inline driver assignment, bulk print / copy / swap, day totals, and a detail panel per route
- **Drivers**: saved usual routes and days pre-fill each new week; this week's changes never touch a saved preference unless you click *Make usual*
- global search (`/` or ⌘K): routes, addresses, family last names, drivers
- **makes the routes** when the file has none: start at TABLE, ≤30 bags, <2 hours, no drive back, spread over Tue/Wed/Thu (optional: most stops per route, e.g. 10 so each route is one Maps link)
- a printable sheet per route (QR codes, numbered stops, apt + building labels, regular/special-diet bags, diet notes, language, checkboxes)
- Google Maps links per route for texting drivers (no app to install)
- **apartment building locating**: set up a complex once, and every household in it is routed to the right building every week
- **driver check-in** (optional): a QR code per route opens a phone page where drivers tap Start, Delivered or Problem and can add a photo. Taps go to a Google Sheet in TABLE's own Google account, wait on the phone when there's no signal, and record real route times. Setup: [docs/CHECKIN-SETUP.md](docs/CHECKIN-SETUP.md)
- **shared building pins** (with check-in on): every computer sees the same apartment setup
- **address list** (opt-in): remembers every delivery door (street, town, unit; no names). Each week it flags new addresses for review, suggests the route where a new household adds the least driving (only when every stop involved has a real map point), and lets you pin a single apartment unit once for good

No accounts, no server, no API keys. Runs entirely in the browser.

**Live app:** https://hobbs2k8.github.io/TABLE-Delivery/
**Picture walkthrough:** https://hobbs2k8.github.io/TABLE-Delivery/walkthrough.html ([source](public/walkthrough.html)). Note: it still shows the earlier wizard layout; retake the screenshots with `npm run walkthrough:shots` after updating the script for the new screens.
Staff instructions: **[docs/MONDAY-GUIDE.md](docs/MONDAY-GUIDE.md)**.

---

## Privacy rules (read before changing anything)

Family data (names, phones, unit numbers) must **never** leave the browser.

| What leaves the browser | Where | Code |
|---|---|---|
| Complex street address (street, city, state, ZIP), once per complex | OpenStreetMap Nominatim | `src/services/geocode.js` |
| A latitude/longitude, once per complex | Overpass API (OSM buildings) | `src/services/buildings.js` |
| Map tile requests | NC OneMap, USGS, OpenStreetMap | `src/services/tiles.js` |
| Household street addresses (street, town), **only** if the coordinator clicks “Find on the map” on the Make routes card and confirms | OpenStreetMap Nominatim | `src/services/geocode.js` (`findMany`) |
| Saved complexes, house pins and the address list (street addresses, units, building/door pins, unit rules; no names), **only** when check-in is set up | TABLE's own Apps Script web app (TABLE's Google account) | `src/store/sync.js` |
| From drivers' phones: each tap (route, stop #, street, unit, building, bags, time, optional photo and note; no names) | TABLE's own Apps Script web app | `src/driver/main.js` |

Route making itself calls no outside service: drive times are estimated from distance. Ask TABLE before using the household lookup with real families; pinning households by hand (or a file with latitude/longitude) avoids it.

The address list is stored in this browser (IndexedDB) once the coordinator clicks **Start the address list**: street, town, ZIP, unit, first/last week seen, reviewed yes/no, and a pin if someone dropped one. Never names, phones, notes or diet details.

That's it. Only files in `src/services/`, `src/store/sync.js` and `src/driver/` may call `fetch` to another site. The uploaded file is parsed in the browser. The parsed week (households, diet notes, last names), drivers (names, phones) and assignments are saved in **this browser's localStorage** (`src/store/local.js`) so the app reopens where it was; they are never sent anywhere, and Settings → Clear all data removes them. Saved complexes/pins contain street addresses, building pins and unit *rules*, never names. Printed sheets carry no household names or phone numbers.

Driver links contain street addresses or building coordinates (never units or names). Google receives those when a driver opens the link, the same as typing the address into Maps.

Check-in links carry the route's stops (number, street, unit, building, bags) in the URL's `#fragment`, which browsers never send to the web host. They also hold TABLE's web app URL and key, so treat printed sheets like the paper they replace.

## Setup

Needs Node 20+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # production build in dist/
node scripts/make-sample.mjs   # regenerate the fake sample data
npm run walkthrough:shots      # retake walkthrough screenshots (needs `npm run dev` running + Google Chrome)
```

Try it with **"Try it with made-up sample data"** on the upload page, or upload `sample-data/monday-macro.xlsx`.

## Deploying (free)

**GitHub Pages (recommended):** push to a GitHub repo, then Settings → Pages → Source: **GitHub Actions**. `.github/workflows/deploy.yml` tests, builds and publishes on every push to `main`.

**Vercel:** import the repo; framework "Vite", build `npm run build`, output `dist`.

`vite.config.js` uses `base: './'` so the build works from any sub-path.

## How it's organized

```
src/
  main.js             app shell: sidebar (This week, Drivers, Settings), top bar, drop-anywhere, keyboard shortcuts
  state.js            this week's data, drivers, assignments + recompute()
  lib/                pure logic, no DOM, fully unit-tested
    address.js        unit splitting ("Apt 4B", "#4B", "Bldg 4", "street, 1A, town"), street normalization, keys
    columns.js        column auto-detection, header-row finding, rows → households (child rows grouped, pickups skipped)
    routing.js        the route search (from monocoder77/table-route-packets, unchanged)
    makeRoutes.js     route-making input/output: map points, day balancing, clockwise naming, time estimates
    routeWorker.js    runs routing.js off the main thread
    parse.js          CSV (PapaParse, UTF-8 or Windows-1252) / Excel (SheetJS) reading
    tableWorkbook.js  TABLE's workbook: per-route sheets as the stop list, MASTER for days/last names, warnings
    drivers.js        usual routes, pre-fill, swap, promote, double-booking, delivery dates, driver message
    text.js           plural / number helpers
    complexes.js      detect complexes, resolve each stop to building / pin / address
    unitRules.js      unit → building rules (range, starts/ends with, 1xx pattern, one-off, rest)
    routes.js         stop order + grouping complex stops by building
    mapsLinks.js      Google Maps URLs, splitting long routes
    issues.js         map items listed under the top-bar warnings
    checkin.js        check-in link (route packed into the #fragment), driver events
    addressBook.js    the address list: door keys, new-this-week check, unit pins, best-route suggestion
  services/           the ONLY code that talks to the internet (see table above)
  store/
    local.js          localStorage (versioned keys, safe parsing): the week, drivers, assignments, UI prefs
    db.js             IndexedDB: complexes, pins, address list, settings, cache
    backup.js         JSON backup export/import + merge (drivers, assignments, preferences, pins, address list)
  ui/                 week.js (routes table), routePanel.js (detail), driversView.js, settingsView.js,
                      columnsView.js (new file layouts), search.js, warnings.js, combobox.js (driver picker),
                      print.js + sheet.js (paper), fileLoad.js, map setup dialogs; dom.js has html`` (auto-escaping)
  styles/             tokens.css (colors, light/dark), app.css, print.css
  driver/             driver.html: the check-in page (main.js) and its outbox (outbox.js, IndexedDB on the phone)
apps-script/Code.gs   the Google Apps Script TABLE pastes into its own Sheet (check-ins, photos, shared pins)
test/                 one test file per lib module + sampleWeek.test.js end-to-end; appsScript.test.js runs Code.gs against fake Google services
sample-data/          fake data only. Never commit real family data (.gitignore helps)
```

### Data flow

`file → readRouteFile → detectColumns (or remembered mapping) → rowsToStops → [Make routes: routingGroups → build → assignmentsFrom] → resolveStops (complexes + pins) → buildRoutes → splitRouteLinks → screens`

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

```bash
node scripts/spot-check.mjs "2026_Current Numbers 11.9.xlsx" "Route 01a,Route 13b,Route 23b"
```

Reads the file the way the app does and compares each named route sheet row by row (stop count, order, regular/special bags, diet notes). Real workbooks stay out of git (`.gitignore` blocks `/*.xlsx` and `*Current Numbers*`).

## Free services and their rules

- **Google Maps URLs**: no key needed. Up to 9 waypoints in the app/desktop, **3 in mobile browsers**, 2,048 characters per URL. Default 10 stops per link (9 waypoints + destination); stops in the same building count once. Long routes split into even parts (11 → 6 + 5), never a lone last stop. See `lib/mapsLinks.js`.
- **Nominatim**: max 1 request/second, results must be cached, no autocomplete. We look up once per complex and cache in IndexedDB.
- **Overpass**: low volume, cached per complex. Public servers are often busy; we time out after 20s, try a second server, and fall back to "Drop a pin".
- **NC OneMap imagery** (6-inch aerial photos, NC state government), **USGS National Map imagery** (public domain, outside NC), **OpenStreetMap tiles** (light use, attribution). Attribution is shown on every map.

## Known limits / next steps

- Without check-in set up, pins are per browser. Back up! (The app reminds you after changes.) With it, they sync through TABLE's Google account; the most recently saved version of a complex wins.
- Map tiles and OSM outlines need internet; everything else works offline once loaded.
- The week, drivers and assignments are per browser (localStorage). Export a backup to move them.
- Moving a stop by hand: "Move to another route" under any stop in the route panel. It goes where it adds the least driving.
- The 30-bag / 2-hour limit warnings apply to routes the app makes, not routes that come in the file.
- Not ported yet from table-route-packets: "best stop order" for one route, the newly-active families list (welcome packets), and "plan a new family".
- Later phases this design leaves room for: pull from Salesforce instead of the Excel macro, a dashboard of check-ins inside the app (today they are read in the Google Sheet), checking time estimates against the Started/Finished times drivers record.
