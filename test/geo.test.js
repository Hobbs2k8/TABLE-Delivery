import { describe, it, expect } from 'vitest';
import { distanceMeters, bearingDegrees, compass, formatDistance, describeFrom } from '../src/lib/geo.js';

// TABLE's depot (311 E Main St, Carrboro) and a point 0.001 degrees of latitude north of it (about 111 m).
const depot = { lat: 35.9111695, lng: -79.0676697 };
const north = { lat: depot.lat + 0.001, lng: depot.lng };
const east = { lat: depot.lat, lng: depot.lng + 0.001 };

describe('distance and direction', () => {
  it('measures straight-line distance in metres', () => {
    expect(distanceMeters(depot, depot)).toBe(0);
    expect(distanceMeters(depot, north)).toBeCloseTo(111.2, 0);
    // a degree of longitude is shorter than a degree of latitude at this latitude (cos 35.9 = 0.81)
    expect(distanceMeters(depot, east)).toBeCloseTo(90.1, 0);
    // Carrboro to Hillsborough is about 17 km as the crow flies
    expect(distanceMeters(depot, { lat: 36.0753, lng: -79.0997 })).toBeGreaterThan(17000);
    expect(distanceMeters(depot, { lat: 36.0753, lng: -79.0997 })).toBeLessThan(19500);
  });

  it('gives compass bearings', () => {
    expect(bearingDegrees(depot, north)).toBeCloseTo(0, 1);
    expect(bearingDegrees(depot, east)).toBeCloseTo(90, 0);
    expect(bearingDegrees(north, depot)).toBeCloseTo(180, 1);
    expect(bearingDegrees(east, depot)).toBeCloseTo(270, 0);
    expect(compass(0)).toBe('N');
    expect(compass(44)).toBe('NE');
    expect(compass(180)).toBe('S');
    expect(compass(359)).toBe('N');
    expect(compass(-90)).toBe('W');
  });

  it('writes distances the way a US driver reads them', () => {
    expect(formatDistance(5)).toBe('here');
    expect(formatDistance(14.9)).toBe('here');
    expect(formatDistance(20)).toBe('70 ft'); // 65.6 ft, rounded to the nearest 10
    expect(formatDistance(111)).toBe('360 ft');
    expect(formatDistance(300)).toBe('980 ft');
    expect(formatDistance(400)).toBe('0.2 mi');
    expect(formatDistance(1609.344)).toBe('1.0 mi');
    expect(formatDistance(16093.44)).toBe('10 mi');
    expect(formatDistance(NaN)).toBe('');
  });

  it('describes where one point is from another', () => {
    expect(describeFrom(depot, north)).toBe('360 ft N');
    expect(describeFrom(depot, east)).toBe('300 ft E');
    expect(describeFrom(depot, depot)).toBe('here');
    expect(describeFrom(null, depot)).toBe('');
  });
});
