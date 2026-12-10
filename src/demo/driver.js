// Demo build only: the driver app with a pretend TABLE sheet (shared with the
// coordinator demo in this browser), a pretend GPS that follows the route, a
// sample photo instead of the camera, and a short tour of the app.

import '../styles/tour.css';
import { installFetch } from './backend.js';
import { samplePhotoFile } from './photos.js';
import { runTour } from '../ui/tour.js';

const TABLE = { lat: 35.9111695, lng: -79.0676697 };
const st = () => globalThis.tableDemoDriver?.state?.();

/** Near the next stop that has a map point (about 80 m away), or at TABLE before there is a route. */
function where() {
  const s = st();
  const stops = (s?.stops || []).filter((x) => x.lat !== null && x.lat !== undefined);
  const next = stops.find((x) => !s.statuses?.has(x.number)) || stops[stops.length - 1];
  const p = next ? { lat: next.lat - 0.0006, lng: next.lng - 0.0004 } : TABLE;
  return { coords: { latitude: p.lat, longitude: p.lng, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
}

function fakeGps() {
  const watches = new Map();
  let n = 0;
  const fake = {
    getCurrentPosition: (ok) => setTimeout(() => ok(where()), 300),
    watchPosition(ok) {
      const id = ++n;
      setTimeout(() => ok(where()), 300);
      watches.set(id, setInterval(() => ok(where()), 2500));
      return id;
    },
    clearWatch(id) {
      clearInterval(watches.get(id));
      watches.delete(id);
    },
  };
  try {
    Object.defineProperty(navigator, 'geolocation', { value: fake, configurable: true });
  } catch {
    // the browser won't let it be replaced: the real location is used
  }
}

export function beforeBoot() {
  installFetch();
  globalThis.tableDemo = { samplePhotoFile };
  fakeGps();
}

export function afterBoot() {
  globalThis.tableDemoTour = startTour;
  // A thin strip above the app, not a floating button: on a phone anything
  // floating covers a control (the Deliver button, the map buttons).
  const css = document.createElement('style');
  css.textContent = `
    :root { --demo-strip: calc(26px + env(safe-area-inset-top)); }
    body { padding-top: var(--demo-strip); }
    .d-route { height: calc(100vh - var(--demo-strip)); height: calc(100dvh - var(--demo-strip)); }
    .d-route > header, .d-sheet-in { padding-top: 0; }
    .d-page { padding-top: 16px; }
    .d-sheet { top: var(--demo-strip); }
    .d-toast { top: calc(72px + var(--demo-strip)); }
    .demo-driver-strip { position: fixed; inset: 0 0 auto 0; z-index: 3000; height: var(--demo-strip);
      padding: env(safe-area-inset-top) 8px 0; box-sizing: border-box; display: flex; align-items: center;
      justify-content: space-between; gap: 8px; background: #1f2937; color: #e5e7eb; font: 600 11px system-ui, sans-serif; }
    .demo-driver-strip b { background: #f5b301; color: #1f2937; border-radius: 4px; padding: 1px 5px; letter-spacing: .04em; }
    .demo-driver-strip button { border: 0; border-radius: 999px; padding: 2px 10px; background: #f5b301; color: #1f2937;
      font: 700 11px system-ui, sans-serif; cursor: pointer; }`;
  document.head.append(css);
  const strip = document.createElement('div');
  strip.className = 'demo-driver-strip';
  strip.innerHTML = '<span><b>DEMO</b> Made-up stops and a pretend GPS</span>';
  const tourBtn = document.createElement('button');
  tourBtn.type = 'button';
  tourBtn.className = 'demo-driver-pill';
  tourBtn.textContent = 'Tour';
  tourBtn.setAttribute('aria-label', 'Take a tour of the driver app');
  tourBtn.addEventListener('click', startTour);
  strip.append(tourBtn);
  document.body.prepend(strip);
}

const onRoute = () => /^#\/r\//.test(location.hash) && !/\/s\//.test(location.hash);
const backToRoute = () => {
  const m = location.hash.match(/^#\/r\/[^/]+/);
  if (m && location.hash !== m[0]) location.hash = m[0];
};
const tab = (name) => () => {
  backToRoute();
  document.querySelector(`[data-act="tab"][data-tab="${name}"]`)?.click();
};

let running = null;
function startTour() {
  running?.close();
  const steps = [
    { el: '.d-top-title', before: backToRoute, title: 'One route, on the phone', text: 'The route opens from the <b>Driver app</b> code on the printed sheet, or the link TABLE texts. It stays saved on the phone, even with no signal.' },
    { el: '[data-act="start"]', before: backToRoute, title: 'Start route', text: 'Tapping this when leaving TABLE tells TABLE the route is on the road, and gives real drive times later.', click: true, doText: 'Your turn: tap Start route.' },
    { el: '#d-map', before: tab('map'), title: 'The map', text: 'Every stop with a known spot. <b>Red</b> is the next stop, <b>green ✓</b> is done, <b>amber</b> had a problem. An apartment building is one marker with its units. The blue dot is the driver (here, a pretend GPS).', zoom: false },
    { el: '.d-maptools', before: tab('map'), title: 'Map buttons', text: '<b>◎</b> shows you and the next stop. <b>⤢</b> shows the whole route. <b>Aerial</b> switches between photos and a street map. Aerial photos help find doors in apartment complexes.' },
    { el: '.d-next', before: tab('map'), title: 'Your next stop', text: 'Address, apartment, bags and how far away it is. <b>Directions</b> opens Google or Apple Maps for turn-by-turn. <b>Deliver</b> opens the stop.' },
    { el: '.d-next a.d-btn.primary', before: tab('map'), title: 'Deliver', text: 'At the door, open the stop.', click: true, doText: 'Your turn: tap Deliver.' },
    { el: '[data-act="demo-photo"]', title: 'The delivery photo', text: 'In real use this is <b>Take delivery photo</b>, which opens the camera. The photo shows the bags at the door: no faces, no license plates. In the demo, use a sample photo.', click: true, doText: 'Your turn: tap Use a sample photo.' },
    { el: '[data-act="send-photo"]', title: 'Check it, then send', text: 'The driver sees the photo first. <b>Send delivery</b> marks the stop delivered. If this family asked to be told, TABLE emails them this photo.', click: true, doText: 'Your turn: tap Send delivery.' },
    { el: '.d-tabs', before: backToRoute, title: 'Map or list', text: 'The <b>List</b> tab shows every stop in order, done or not. Useful when a stop has no spot on the map.' },
    { el: '#d-header', before: backToRoute, title: 'Is it reaching TABLE?', text: 'The top line says if taps are waiting to send. With no signal they wait on the phone and send themselves later. Nothing is lost.' },
    { title: 'That’s the driver app', text: 'Try it: deliver a few more stops, report a <b>Problem</b>, or use the list. Everything you do shows on the <b>Live</b> map and in <b>TABLE’s sheet</b> in the demo.' },
  ];
  if (!onRoute()) steps.unshift({ title: 'Open a route first', text: 'Pick a route on this screen, then start the tour again.' });
  running = runTour(steps, { chapter: 'Driver app', zoomRoot: document.getElementById('app'), onClose: () => (running = null) });
}
