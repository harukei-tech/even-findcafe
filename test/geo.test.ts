import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  bearingDeg, clockDirection, compass8, directionStrip, distanceM, formatDistance, relativeDeg, walkMinutes,
} from '../src/geo/geo';
import { mapLinks, truncateBytes } from '../src/cafes/format';

const tokyoSt = { lat: 35.6812, lng: 139.7671 };
const yurakucho = { lat: 35.6751, lng: 139.763 };

test('distance Tokyo Station -> Yurakucho is about 770 m', () => {
  const d = distanceM(tokyoSt, yurakucho);
  assert.ok(d > 730 && d < 810, String(d));
});

test('bearing to the north / east', () => {
  assert.ok(Math.abs(bearingDeg({ lat: 35, lng: 139 }, { lat: 35.01, lng: 139 })) < 0.01);
  assert.ok(Math.abs(bearingDeg({ lat: 35, lng: 139 }, { lat: 35, lng: 139.01 }) - 90) < 0.1);
  assert.equal(compass8(bearingDeg(tokyoSt, yurakucho)), 'SW');
});

test('relative angle wraps to -180..180', () => {
  assert.equal(relativeDeg(10, 350), 20);
  assert.equal(relativeDeg(350, 10), -20);
  assert.equal(relativeDeg(180, 0), 180);
});

test('clock direction', () => {
  assert.equal(clockDirection(0), 12);
  assert.equal(clockDirection(90), 3);
  assert.equal(clockDirection(-90), 9);
  assert.equal(clockDirection(60), 2);
});

test('compass8 boundaries', () => {
  assert.equal(compass8(0), 'N');
  assert.equal(compass8(359), 'N');
  assert.equal(compass8(22), 'N');
  assert.equal(compass8(23), 'NE');
  assert.equal(compass8(270), 'W');
});

test('direction strip puts the marker in the right place', () => {
  assert.equal(directionStrip(0, 5), '◀ ──▲── ▶');
  assert.equal(directionStrip(-90, 5), '◀ ▲──── ▶');
  assert.equal(directionStrip(90, 5), '◀ ────▲ ▶');
  assert.match(directionStrip(-120), /turn left/);
  assert.match(directionStrip(150), /turn right/);
});

test('distance / time formatting', () => {
  assert.equal(formatDistance(83), '85 m');
  assert.equal(formatDistance(1234), '1.2 km');
  assert.equal(formatDistance(12_345), '12 km');
  assert.equal(walkMinutes(10), 1);
  assert.equal(walkMinutes(800), 10);
});

test('truncateBytes respects UTF-8 byte limits and never splits a character', () => {
  const s = 'スターバックス コーヒー 東京駅日本橋口店';
  const t = truncateBytes(s, 30);
  assert.ok(new TextEncoder().encode(t).length <= 30);
  assert.ok(t.endsWith('..'));
  assert.equal(truncateBytes('short', 30), 'short');
});

test('map links contain destination and walking mode', () => {
  const l = mapLinks({ id: 'node/1', name: 'カフェ A', lat: 35.1, lng: 139.2, distanceM: 0, bearingDeg: 0, osmUrl: '' });
  assert.match(l.google, /destination=35\.1,139\.2&travelmode=walking/);
  assert.match(l.apple, /daddr=35\.1,139\.2&dirflg=w/);
});
