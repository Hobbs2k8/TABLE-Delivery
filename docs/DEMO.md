# The demo

A copy of the app for people to try before it is used for real. It is the same app with a made-up week, pretend drivers and a pretend version of TABLE's Google Sheet, plus a guided tour that zooms in on each part of the screen and explains it.

The point is feedback: testers write down what is confusing, missing or wrong in **Notes for the team** and send it back.

## What testers get

- **The whole coordinator app** with a made-up week already loaded: 59 pretend households on 4 routes, 4 pretend drivers (three with a usual route, one without), check-in already connected, and 8 pretend families on the Contacts tab who asked to be told when food arrives.
- **A guided tour** in 7 short chapters (about 10 minutes in all). Each step dims the page, moves a spotlight to one control and explains it; some steps zoom in. Steps marked *Your turn* wait for the tester to click the real control. Back, Next, Skip, and the arrow keys and Esc all work. The chapters:
  1. Find your way around
  2. This week's routes (assigning a driver, the route panel, printing)
  3. Drivers and steady routes
  4. The driver app (opens it in a phone frame, then an 11-step tour inside the phone: start the route, the map, deliver a stop with a photo)
  5. Watching deliveries live (starts pretend deliveries and watches them arrive on the Live map)
  6. TABLE's sheet and family messages
  7. Settings and your notes
- **A bar across the top** with:
  - **Guided tour**: pick any chapter; finished chapters are ticked.
  - **Try the driver app**: the real driver app in a phone frame, for any route. A pretend GPS puts the driver about 80 m from the next stop, and **Use a sample photo** stands in for the camera.
  - **Simulate deliveries**: pretend drivers start every route and mark stops one by one (mostly delivered with a photo, about one in nine a problem), so **Live** fills in on its own.
  - **TABLE's sheet**: what TABLE's Google Sheet would hold: the Deliveries tab, the Contacts tab (testers can add a pretend family), and the emails and texts families would have been sent, with the photos.
  - **Notes for the team**: write notes, then Copy, Download or Email them. Notes are kept in the browser and survive Reset.
  - **Reset**: back to the starting week. Notes are kept.

## What is real and what is pretend

Real: every screen, button and rule of the app, the route making and keeping, the driver app, and TABLE's actual Apps Script (`apps-script/Code.gs`), which runs in the browser against a pretend Google account. So when a driver marks a stop, the same code that would email a family decides whether to, and what the email says.

Pretend:

- **No email or text is sent.** Messages are only recorded and shown under TABLE's sheet.
- **No family is real.** The households, phones (555 numbers) and emails (`@example.org`) are made up.
- **Nothing goes to Google.** The pretend sheet, Drive folder and photos live in the browser's storage.
- **The GPS and camera are pretend** in the driver app (a sample photo is drawn in the browser).
- **Live checks every 5 seconds** in the demo so it moves quickly; the real app checks every 30.

Things to tell testers:

- **Each browser has its own demo.** Two people do not see each other's changes, and a phone that opens the driver app link has its own pretend sheet, so its taps do not show on the computer's Live map. Use **Try the driver app** on the computer to see the two sides together.
- **Map pictures need internet** (aerial photos and street maps load from the same public map services as the real app). Everything else works offline once the page has loaded.
- **The demo keeps its data apart from the real app.** It uses its own storage names, so trying the demo on a computer that also runs the real app does not touch the real week, drivers or pins.
- **Email them** in Notes opens the tester's own email program with the notes filled in and no address; they choose who to send it to.

## Running it

```bash
npm run dev:demo      # http://localhost:5173 and http://localhost:5173/driver.html
npm run build:demo    # static files in dist-demo/
```

`dist-demo/` is a plain static site like `dist/`: it can be hosted anywhere that serves files (GitHub Pages, Vercel, Netlify), at any address, including a sub-folder.

## How it is built (for developers)

- Everything demo-only is in `src/demo/`, plus the tour engine in `src/ui/tour.js` and `src/styles/tour.css`. `src/main.js` and `src/driver/main.js` load it only when `import.meta.env.MODE === 'demo'`, so `npm run build` leaves it out entirely (check: the normal build contains no "DEMO-TABLE" or "tableDemo").
- Storage is separate in demo mode: localStorage keys start with `table-demo.v1.` (driver app: `demo.`), and the IndexedDB databases are `table-route-sheets-demo` and `table-driver-checkin-demo`.
- `src/demo/backend.js` wraps `fetch` so requests to the made-up web app address (`https://script.google.com/macros/s/DEMO-TABLE-route-sheets-not-real/exec`) never leave the browser. It runs `apps-script/Code.gs` against the fake Google services in `src/demo/fakeGoogle.js` and saves the pretend account in localStorage, so every tab and the phone-frame window share it. Photos are kept under a size budget (photos attached to emails first, then the newest). Every other request (map tiles, a household lookup a tester chooses) goes out exactly as in the real app.
- `src/demo/coordinator.js`: the bar, first-visit setup, the simulator, TABLE's sheet and notes. `src/demo/driver.js`: the pretend GPS, the demo strip and the driver app tour. `src/demo/tours.js`: the coordinator tour text and steps. `src/demo/photos.js`: the drawn sample photos.
- Tour steps point at the real app's elements. If a screen changes, a step whose target is gone falls back to a centered card, so the tour never gets stuck, but its text may then be wrong: walk the tour after changing a screen.
- `test/demoBackend.test.js` checks the pretend backend (setup, the key check, a delivery with a photo emailing an opted-in family, Live's progress read, a text, the photo budget). The tour itself was checked by walking every step in a real browser; that script is not committed.
