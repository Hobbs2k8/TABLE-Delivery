// The driver's route map (Leaflet). Aerial photos by default, because at an
// apartment complex the driver needs to see the buildings, not just roads.
//
// - one marker per place: a numbered circle for a house, a lettered tag with
//   "stops left" for a building; the next place is red and pulses
// - the route in order as a dashed line, and a straight line from the driver to the next place
// - the driver's own position (from the phone's GPS; never sent anywhere)
//
// Only what the route's link carried is drawn: stops with no map point aren't on the map.

import L from 'leaflet';
import { satelliteLayer, streetLayer } from '../services/tiles.js';
import { placeStatus, buildingText } from '../lib/driverRoute.js';

const ORANGE_COUNTY = [36.06, -79.1];
const PAD_RIGHT = [80, 48]; // keeps markers out from under the buttons down the right edge
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function markerHtml(place, status, isNext, statuses) {
  const left = place.stops.filter((s) => !statuses.has(s.number)).length;
  const cls = `pm pm-${status}${isNext ? ' pm-next' : ''}`;
  if (place.label) {
    const short = place.label.length > 10 ? `${place.label.slice(0, 9)}…` : place.label;
    const count = status === 'done' ? '✓' : left;
    return `<div class="${cls} pm-tag"><span>${esc(place.label.length <= 4 ? place.label : short)}</span><b>${count}</b></div>`;
  }
  if (place.stops.length > 1) return `<div class="${cls} pm-dot">${status === 'done' ? '✓' : place.first}<b>×${place.stops.length}</b></div>`;
  return `<div class="${cls} pm-dot">${status === 'done' ? '✓' : place.first}</div>`;
}

export function createRouteMap(el, { onPlace, view = null } = {}) {
  // zoomAnimation off: Leaflet's zoom animation ends on a timer that can't be cancelled, and throws if the
  // driver leaves the route screen within a quarter second of a zoom. Nothing here needs an animated zoom.
  const map = L.map(el, { zoomControl: false, maxZoom: 21, minZoom: 8, zoomAnimation: false }).setView(view ? [view.lat, view.lng] : ORANGE_COUNTY, view?.zoom ?? 11);
  const sat = satelliteLayer().addTo(map);
  const street = streetLayer();
  const placesLayer = L.layerGroup().addTo(map);
  const meLayer = L.layerGroup().addTo(map);
  let places = [];
  let statuses = new Map();
  let nextNumber = null;
  let me = null;
  let routeLine = null;
  let toNext = null;
  let youDot = null;
  let youRing = null;

  const nextPlace = () => places.find((p) => p.stops.some((s) => s.number === nextNumber)) || null;

  function drawGuides() {
    if (routeLine) routeLine.remove();
    if (toNext) toNext.remove();
    routeLine = places.length > 1 ? L.polyline(places.map((p) => [p.lat, p.lng]), { color: '#ffd400', weight: 3, opacity: 0.85, dashArray: '2 8', lineCap: 'round', interactive: false }).addTo(map) : null;
    const np = nextPlace();
    toNext = me && np ? L.polyline([[me.lat, me.lng], [np.lat, np.lng]], { color: '#ffffff', weight: 3, opacity: 0.95, dashArray: '8 8', interactive: false }).addTo(map) : null;
  }

  function draw() {
    placesLayer.clearLayers();
    const np = nextPlace();
    for (const p of places) {
      const icon = L.divIcon({ className: 'pm-wrap', html: markerHtml(p, placeStatus(p, statuses), p === np, statuses), iconSize: [0, 0] });
      const label = p.label ? `${buildingText(p.label)}: ${p.stops.length} stop${p.stops.length === 1 ? '' : 's'}` : `Stop ${p.first}`;
      L.marker([p.lat, p.lng], { icon, title: label, alt: label, keyboard: false, zIndexOffset: p === np ? 1000 : 0 })
        .on('click', () => onPlace?.(p))
        .addTo(placesLayer);
    }
    drawGuides();
  }

  const api = {
    map,

    /** Draw the route's places. nextStopNumber is the stop the driver is heading to (or null). */
    setPlaces(newPlaces, newStatuses, nextStopNumber) {
      places = newPlaces;
      statuses = newStatuses;
      nextNumber = nextStopNumber;
      draw();
    },

    /** The driver's position, or null when the phone doesn't know it. */
    setPosition(pos) {
      me = pos;
      if (!pos) {
        meLayer.clearLayers();
        youDot = youRing = null;
      } else if (youDot) {
        youDot.setLatLng([pos.lat, pos.lng]);
        youRing.setLatLng([pos.lat, pos.lng]).setRadius(Math.min(pos.accuracy || 0, 150));
      } else {
        youRing = L.circle([pos.lat, pos.lng], { radius: Math.min(pos.accuracy || 0, 150), color: '#2f80ff', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(meLayer);
        youDot = L.circleMarker([pos.lat, pos.lng], { radius: 8, color: '#ffffff', weight: 3, fillColor: '#2f80ff', fillOpacity: 1, interactive: false }).addTo(meLayer);
      }
      drawGuides();
    },

    /** Show every place on the route. */
    fitRoute() {
      if (!places.length) return;
      map.fitBounds(L.latLngBounds(places.map((p) => [p.lat, p.lng])), { paddingTopLeft: [40, 40], paddingBottomRight: PAD_RIGHT, maxZoom: 18, animate: false });
    },

    /** Show where the driver is and where they are going. Falls back to the next place alone. */
    fitMeAndNext() {
      const np = nextPlace();
      if (me && np) map.fitBounds(L.latLngBounds([[me.lat, me.lng], [np.lat, np.lng]]), { paddingTopLeft: [56, 56], paddingBottomRight: [80, 56], maxZoom: 19, animate: true });
      else if (np) map.setView([np.lat, np.lng], 19, { animate: true });
      else if (me) map.setView([me.lat, me.lng], 17, { animate: true });
    },

    /** Centre on one place, close enough to see the building. */
    focusPlace(place, zoom = 19) {
      map.setView([place.lat, place.lng], zoom, { animate: true });
    },

    setStyle(name) {
      if (name === 'street') {
        map.removeLayer(sat);
        street.addTo(map);
      } else {
        map.removeLayer(street);
        sat.addTo(map);
      }
    },

    view() {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
    },

    invalidate() {
      if (map._loaded) map.invalidateSize();
    },

    remove() {
      // A pan or zoom still animating when the map is removed throws on its next frame, so stop it first.
      try {
        map.stop();
      } catch {
        /* nothing was animating */
      }
      map.remove();
    },
  };
  return api;
}
