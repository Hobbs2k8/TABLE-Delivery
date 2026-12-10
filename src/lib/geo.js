// Distance and direction between two map points, in the units a US driver
// reads at a glance (feet and miles). Pure functions, no DOM.
// Tested in test/geo.test.js.

const EARTH_M = 6371008.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;
const M_PER_FT = 0.3048;
const M_PER_MI = 1609.344;

/** Straight-line distance in metres between { lat, lng } points. */
export function distanceMeters(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from a to b in degrees (0 = north, 90 = east). */
export function bearingDegrees(a, b) {
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** "here", "350 ft", "0.4 mi", "12 mi". GPS is not accurate to a few metres, so nothing closer than 15 m is shown as a number. */
export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 15) return 'here';
  const ft = meters / M_PER_FT;
  if (ft < 1000) return `${Math.max(50, Math.round(ft / 10) * 10)} ft`;
  const mi = meters / M_PER_MI;
  return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
}

/** "350 ft NE" from one point to another, or "here". '' when either point is missing. */
export function describeFrom(from, to) {
  if (!from || !to) return '';
  const d = distanceMeters(from, to);
  const text = formatDistance(d);
  return text === 'here' ? text : `${text} ${compass(bearingDegrees(from, to))}`;
}
