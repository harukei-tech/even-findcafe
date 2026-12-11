import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buildRoute, guidance, locate, maneuverGlyph, maneuverText, type RawStep } from '../src/route/route';

// 原点から北へ 200 m → 右折して東へ 100 m の L 字ルート
const O = { lat: 35.68, lng: 139.76 };
const mLat = 1 / 111_320;
const mLng = 1 / (111_320 * Math.cos((O.lat * Math.PI) / 180));
const pt = (north: number, east: number) => ({ lat: O.lat + north * mLat, lng: O.lng + east * mLng });
const ll = (north: number, east: number): [number, number] => { const p = pt(north, east); return [p.lng, p.lat]; };

const steps: RawStep[] = [
  { distance: 200, name: 'Main St', maneuver: { type: 'depart', bearing_after: 0 } },
  { distance: 100, name: 'Cafe Rd', maneuver: { type: 'turn', modifier: 'right', bearing_after: 90 } },
  { distance: 0, name: 'Cafe Rd', maneuver: { type: 'arrive', bearing_after: 0 } },
];
const route = buildRoute([ll(0, 0), ll(100, 0), ll(200, 0), ll(200, 50), ll(200, 100)], steps, 240);

test('route length and maneuver positions', () => {
  assert.ok(Math.abs(route.total - 300) < 1, String(route.total));
  assert.deepEqual(route.maneuvers.map((m) => Math.round(m.along)), [0, 200, 300]);
});

test('locate projects the position onto the route', () => {
  const p = locate(route, pt(50, 5)); // 東に 5 m ずれて 50 m 進んだ所
  assert.ok(Math.abs(p.along - 50) < 1);
  assert.ok(Math.abs(p.offset - 5) < 0.5);
  assert.ok(Math.abs(p.segmentBearing) < 1);
  const q = locate(route, pt(203, 40)); // 曲がった後
  assert.ok(Math.abs(q.along - 240) < 1);
  assert.ok(Math.abs(q.segmentBearing - 90) < 1);
});

test('guidance: next turn, distance and remaining', () => {
  const g = guidance(route, 50);
  assert.equal(g.next.modifier, 'right');
  assert.ok(Math.abs(g.distanceToNext - 150) < 1);
  assert.ok(Math.abs(g.remaining - 250) < 1);
  assert.equal(g.then, undefined);
  assert.equal(maneuverText(g.next), 'turn right');
  assert.equal(maneuverGlyph(g.next), '▶');
});

test('guidance after the turn points at arrival; "then" for close turns', () => {
  const g = guidance(route, 250);
  assert.equal(g.next.type, 'arrive');
  assert.equal(maneuverGlyph(g.next), '●');
  const near = guidance(route, 190); // 右折の直前 → 到着は 100 m 先なので then は無し
  assert.equal(near.next.modifier, 'right');
  const close = buildRoute(
    [ll(0, 0), ll(100, 0), ll(100, 20)],
    [
      { distance: 100, maneuver: { type: 'depart' } },
      { distance: 20, maneuver: { type: 'turn', modifier: 'slight left' } },
      { distance: 0, maneuver: { type: 'arrive' } },
    ],
    100,
  );
  const gc = guidance(close, 10);
  assert.equal(maneuverText(gc.next), 'bear left');
  assert.equal(gc.then?.type, 'arrive');
});

test('off-route offset is large far from the route', () => {
  assert.ok(locate(route, pt(100, 80)).offset > 70);
});

test('hint keeps progress on an out-and-back route', () => {
  // 北へ 100 m 行って同じ道を戻る (往復) ルート
  const back = buildRoute([ll(0, 0), ll(100, 0), ll(0, 1)], [{ distance: 200, maneuver: { type: 'depart' } }, { distance: 0, maneuver: { type: 'arrive' } }], 160);
  const p = pt(40, 0.5);
  assert.ok(locate(back, p, 150).along > 100, 'with hint on the way back');
  assert.ok(locate(back, p, 30).along < 100, 'with hint on the way out');
});

test('a large jump forward between fixes is still tracked', () => {
  // 50 m 地点から一気に 240 m 地点 (曲がった後) へ
  assert.ok(Math.abs(locate(route, pt(203, 40), 50).along - 240) < 1);
});
