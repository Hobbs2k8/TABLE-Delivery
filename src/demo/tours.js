// Demo build only: the guided tour's chapters for the coordinator app.
// Each chapter is a list of steps for src/ui/tour.js. Steps point at the real
// app, so if a screen changes, change its step here too.
//
// ctx: { app, state, openDriverApp, openSimulator, startSimulation, openSheet, openNotes, closeModals }

const q = (sel) => document.querySelector(sel);
/** The first element matching `sel` whose text matches `re`. */
const byText = (sel, re) => () => [...document.querySelectorAll(sel)].find((e) => re.test(e.textContent || '')) || null;
/** A Settings section, found by its heading. */
const section = (re) => () => byText('#main section.setting h2', re)()?.closest('section') || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Go to a page of the app, closing dialogs and the route panel first. */
const page = (ctx, view, { keepPanel = false } = {}) => async () => {
  ctx.closeModals();
  if (!keepPanel && ctx.state.panelRoute) ctx.app.closePanel();
  if (ctx.state.view !== view) ctx.app.show(view);
  await sleep(150);
};

const openRoute = (ctx, index) => async () => {
  ctx.closeModals();
  if (ctx.state.view !== 'week') ctx.app.show('week');
  const r = ctx.state.routes[index];
  if (r && ctx.state.panelRoute !== r.id) ctx.app.openRoute(r.id);
  await sleep(200);
};

export const CHAPTERS = [
  {
    id: 'around',
    title: 'Find your way around',
    blurb: 'The pages, this week’s file, search and checks.',
    minutes: 1,
    steps: (ctx) => [
      {
        before: page(ctx, 'week'),
        title: 'What this app does',
        text: 'Each week TABLE’s file of households becomes <b>route sheets</b> for drivers: who drives what, in what order, with maps, printed sheets and a phone app. This tour shows where everything is.',
      },
      {
        el: '.demo-bar',
        title: 'The demo bar',
        text: 'Only in this demo. <b>Notes for the team</b> is where you write down what to change. <b>Reset</b> puts the made-up week back. The other buttons try things that normally happen on drivers’ phones.',
      },
      { el: '#sidebar nav', title: 'The pages', text: '<b>This week</b>: the routes. <b>Live</b>: deliveries as they happen. <b>New families</b>: welcome new households. <b>Drivers</b>: your volunteers and their usual routes. <b>Settings</b>: connections and backups.' },
      { el: '#topbar .file', title: 'This week’s file', text: 'The file loaded now, when, and its totals. Every Monday you load TABLE’s new file; the app reads it in this browser and never uploads family data.' },
      { el: '[data-replace]', title: 'Load next week', text: 'Click <b>Replace file</b>, or drop a file anywhere on the page. TABLE’s workbook works as it is.' },
      { el: '[data-search]', title: 'Search everything', text: 'Find a route, an address, a family’s last name or a driver. Press <b>/</b> from anywhere.' },
      { el: '[data-warnings]', title: 'Map checks', text: 'Things to look at before printing, such as an apartment complex whose buildings aren’t set up yet, so drivers would get only a street address.' },
    ],
  },
  {
    id: 'week',
    title: 'This week’s routes',
    blurb: 'Assign drivers, open a route, send it to the driver.',
    minutes: 2,
    steps: (ctx) => [
      { el: 'table.routes', before: page(ctx, 'week'), title: 'Every route this week', text: 'One row per route: driver, stops, households, regular and special-diet bags, and a status. <b>Needs map check</b> means a stop could be found more exactly.', zoom: false },
      { el: '.status-line', before: page(ctx, 'week'), title: 'What still needs doing', text: 'A quick count of loose ends, like routes without a driver.' },
      {
        el: () => q('button.driver-btn.is-empty') || q('button.driver-btn'),
        before: page(ctx, 'week'),
        title: 'Give a route a driver',
        text: 'Route 4 has no driver yet.',
        click: true,
        doText: 'Your turn: click Assign.',
      },
      {
        el: '.popover',
        title: 'Pick or type a name',
        text: 'Choose a saved driver, or type a new name to add one. The note beside a name shows what they already drive.',
        until: () => !q('.popover'),
        doText: 'Your turn: pick Dee Morales.',
      },
      {
        el: 'table.routes tbody tr:nth-child(3)',
        before: page(ctx, 'week'),
        title: 'Open a route',
        text: 'Click a row to see that route’s details.',
        click: true,
        doText: 'Your turn: click Route 3.',
      },
      { el: '#panel .detail-head', before: openRoute(ctx, 2), title: 'The route at a glance', text: 'Stops, households, bags and about how long it takes. Routes the app makes are kept within TABLE’s limits (30 bags, 2 hours) and flagged if a change pushes them over. Routes that come in TABLE’s file are shown as they are, even when they go over, like this one.' },
      { el: '[data-copy-msg]', before: openRoute(ctx, 2), title: 'Send it to the driver', text: '<b>Copy message to driver</b> copies a text with the Google Maps directions and a link to the <b>driver app</b>. Paste it into a text message.' },
      { el: '#panel section.detail-section', before: openRoute(ctx, 2), title: 'Google Maps, in parts', text: 'Google Maps takes about 10 stops per link, so long routes are split into parts. The driver opens the next part when one is done.' },
      { el: '#panel li.stop', before: openRoute(ctx, 2), title: 'Each stop', text: 'Address, bags, and two fixes: <b>Pin exact spot</b> for a hard-to-find house, and <b>Move to another route</b>, which puts the stop where it adds the least driving.' },
      { el: '#panel [data-print]', before: openRoute(ctx, 2), title: 'Print the sheet', text: 'The paper sheet lists stops in order with apartment and building labels and checkboxes. Its QR codes open Google Maps and the <b>driver app</b>. (In the demo it opens your browser’s print window.)' },
    ],
  },
  {
    id: 'drivers',
    title: 'Drivers and steady routes',
    blurb: 'Usual routes, and why routes stay the same week to week.',
    minutes: 2,
    steps: (ctx) => [
      { el: '#main table', before: page(ctx, 'drivers'), title: 'Your drivers', text: 'Name, phone, notes, and the routes and days they usually drive. Edit any cell by clicking it.', zoom: false },
      { el: '#main [data-field="usualRoutes"]', before: page(ctx, 'drivers'), title: 'Usual routes', text: 'Each new week, every route is given to the driver who usually drives it. Changes on This week are for that week only, unless you click <b>Make usual</b>.' },
      { el: '#main [data-day]', before: page(ctx, 'drivers'), title: 'Usual days', text: 'If a driver only drives on some days, set them here so they are only matched on those days.' },
      {
        before: page(ctx, 'drivers'),
        title: 'Routes that stay the same',
        text: 'When TABLE’s file has no routes, the app makes them. It then <b>keeps last week’s routes</b>: every household stays on its route, in the same order, and new households go where they add the least driving. So drivers keep a familiar route. <b>Make all routes fresh</b> redoes everything when TABLE wants that.<br><br>To try it: Settings, Sample data, <b>Unrouted list</b>.',
      },
      {
        before: page(ctx, 'drivers'),
        title: 'And when a route is renamed',
        text: 'If a driver’s usual route can’t be found by name, the app suggests the route most like the one they drove last time, for example “8 of 10 stops the same”.',
      },
    ],
  },
  {
    id: 'driver-app',
    title: 'The driver app',
    blurb: 'What drivers see on their phone. Try delivering a stop.',
    minutes: 3,
    noAutoNext: true,
    steps: (ctx) => [
      {
        el: '.demo-phone',
        before: async () => {
          ctx.closeModals();
          if (!q('.demo-phone')) ctx.openDriverApp(ctx.state.routes[0]?.id);
          await sleep(1200);
        },
        title: 'The driver’s phone',
        text: 'This is what a driver sees after scanning the <b>Driver app</b> code on the sheet. Nothing to install. It works with no signal, and the driver’s location never leaves the phone.',
        zoom: false,
      },
      { el: '.demo-phone-modal [data-route]', title: 'Any route', text: 'Switch routes here to see each driver’s view.' },
      {
        el: '[data-driver-tour]',
        title: 'Try it yourself',
        text: 'This starts a hands-on tour inside the phone: start the route, follow the map, deliver a stop with a photo. When you’re done, close this window and open <b>Guided tour</b> for the next chapter, <b>Watching deliveries live</b>.',
        click: true,
        doText: 'Your turn: click Tour of the driver app.',
      },
    ],
  },
  {
    id: 'live',
    title: 'Watching deliveries live',
    blurb: 'The map that fills in as drivers deliver.',
    minutes: 2,
    steps: (ctx) => [
      { el: '.live-summary', before: page(ctx, 'live'), title: 'The day so far', text: 'How many routes have started and finished, and how many stops are marked.' },
      { el: '.live-map-wrap', before: page(ctx, 'live'), title: 'Every route on one map', text: 'Each stop is a dot: <b>gray</b> not yet, <b>green</b> delivered, <b>amber</b> a problem. A driver’s initials sit at the <b>last stop they marked</b>. It is not live GPS: it moves when drivers tap.', zoom: false },
      { el: '.live-side', before: page(ctx, 'live'), title: 'Every route in a list', text: 'Driver, progress and the time of their last tap. A route that has gone quiet for 30 minutes is flagged, which can also just mean no signal.', zoom: false },
      {
        el: '.demo-bar [data-demo="simulate"]',
        before: page(ctx, 'live'),
        title: 'Let’s make it move',
        text: 'In real life drivers’ taps fill this in. Here, pretend drivers can do a whole day in about two minutes.',
        click: true,
        doText: 'Your turn: click Simulate deliveries.',
      },
      { el: '[data-go]', title: 'Start the day', text: 'Pretend drivers start their routes and deliver, mostly with photos, now and then with a problem.', click: true, doText: 'Your turn: click Start and open Live.' },
      {
        el: '.live-summary',
        before: page(ctx, 'live'),
        title: 'Here they come',
        text: 'The map asks TABLE’s sheet for new taps every few seconds (every 30 seconds in real use).',
        until: () => !/^\s*0 of/.test(q('.live-summary')?.textContent || '0 of'),
        doText: 'Wait a few seconds for the first taps…',
      },
      { el: '.live-route', before: page(ctx, 'live'), title: 'Open a route', text: 'Click a route to see each of its stops.', click: true, doText: 'Your turn: click the first route.' },
      { el: '.live-timeline', title: 'Stop by stop', text: 'When each stop was marked, any problem and the driver’s note, the delivery photo, and whether the family was told. Press Esc or <b>All routes</b> to go back.', zoom: false },
      { el: '.live-photos-toggle', title: 'Photo previews', text: 'Off by default. In real use photos are private to TABLE’s Google account, so previews only load for staff signed in to it.' },
    ],
  },
  {
    id: 'sheet',
    title: 'TABLE’s sheet and family messages',
    blurb: 'Where taps are recorded, and what families receive.',
    minutes: 2,
    steps: (ctx) => {
      const tab = (name) => async () => {
        ctx.closeModals();
        ctx.openSheet(name);
        await sleep(250);
      };
      return [
        { el: '.demo-sheet-modal .demo-table-wrap', before: tab('deliveries'), title: 'The Deliveries tab', text: 'In real use this is a Google Sheet in <b>TABLE’s own Google account</b>. Every tap is a row: when, which route and stop, what happened, the photo, and whether the family was told.', zoom: false },
        { el: '.demo-sheet-modal .demo-table-wrap', before: tab('contacts'), title: 'The Contacts tab', text: 'Families who asked to be told when food arrives, typed in by TABLE staff. <b>Notify by</b> is their consent: if it is empty, they are never messaged. The app itself never sees this tab.', zoom: false },
        { el: '.demo-sheet-modal [data-sheet-content]', before: tab('emails'), title: 'What families get by email', text: 'A short message with the delivery photo. It never includes the address. At most one message per address per day. Email is free from TABLE’s Google account.', zoom: false },
        { el: '.demo-sheet-modal [data-sheet-content]', before: tab('texts'), title: 'And by text', text: 'Texting needs a paid Twilio account and carrier registration, and a text carries no photo. Start with email.', zoom: false },
      ];
    },
    cleanup: (ctx) => ctx.closeModals(),
  },
  {
    id: 'settings',
    title: 'Settings and your notes',
    blurb: 'Connections, backups, privacy, and how to send feedback.',
    minutes: 1,
    steps: (ctx) => [
      { el: section(/Driver app check-in/), before: page(ctx, 'settings'), title: 'Connecting TABLE’s sheet', text: 'Done once by TABLE: a Google Sheet in TABLE’s account with a small script. In the demo it is already connected to a pretend sheet.' },
      { el: section(/^Backup/), before: page(ctx, 'settings'), title: 'Backups', text: 'Drivers, usual routes and building pins live in this browser. Export a backup now and then, and import it on another computer.' },
      { el: section(/Sample data/), before: page(ctx, 'settings'), title: 'Other sample files', text: '<b>TABLE workbook</b> is shaped like TABLE’s real file. <b>Unrouted list</b> has no routes, so you can try making routes.' },
      { el: section(/^Privacy/), before: page(ctx, 'settings'), title: 'Privacy', text: 'Family names and phone numbers never leave the browser. Printed sheets and driver links carry no names or phone numbers.' },
      { el: '.demo-bar [data-demo="notes"]', title: 'Tell the team', text: 'That’s the tour. Please write down anything confusing, missing or wrong, then <b>Copy</b>, <b>Download</b> or <b>Email</b> your notes to the team.', click: true, doText: 'Your turn: click Notes for the team.' },
    ],
  },
];
