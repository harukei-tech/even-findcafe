/**
 * 徒歩ルートの経路追従 (純粋関数)。
 * - ルート形状 (折れ線) 上で現在地がどこか (始点からの距離 along / 経路からのずれ offset) を求める
 * - 次の曲がり角と案内文を作る
 */
import { bearingDeg, compass8, type LatLng } from '../geo/geo';

export type Maneuver = {
  /** OSRM の maneuver.type (turn / depart / arrive / end of road / fork / roundabout ...) */
  type: string;
  /** left / right / slight left / sharp right / straight / uturn ... */
  modifier?: string;
  /** 曲がった後の道の名前 */
  name: string;
  /** 曲がった後の進行方位 [度] */
  bearingAfter: number;
  /** ルート始点からの距離 [m] */
  along: number;
};

export type Route = {
  coords: LatLng[];
  /** coords[i] までの累積距離 [m] */
  cum: number[];
  total: number;
  durationS: number;
  maneuvers: Maneuver[];
};

export type RawStep = {
  distance: number;
  name?: string;
  maneuver: { type: string; modifier?: string; bearing_after?: number };
};

const M_PER_DEG = 111_320;
/** 前回位置からの進み 1 m を、経路からのずれ何 m 分とみなすか */
const HINT_WEIGHT = 0.2;

/** OSRM の geometry (GeoJSON の [lng, lat] 配列) と steps から Route を作る */
export function buildRoute(lngLat: [number, number][], steps: RawStep[], durationS: number): Route {
  const coords = lngLat.map(([lng, lat]) => ({ lat, lng }));
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + planarDist(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1] ?? 0;

  // step.distance の合計と形状の長さはわずかにずれるので、形状の長さに合わせて按分する
  const stepSum = steps.reduce((s, st) => s + st.distance, 0);
  const scale = stepSum > 0 ? total / stepSum : 1;
  let acc = 0;
  const maneuvers = steps.map((st) => {
    const m: Maneuver = {
      type: st.maneuver.type,
      modifier: st.maneuver.modifier,
      name: st.name ?? '',
      bearingAfter: st.maneuver.bearing_after ?? 0,
      along: acc * scale,
    };
    acc += st.distance;
    return m;
  });
  return { coords, cum, total, durationS, maneuvers };
}

export type Position = {
  /** 始点からの距離 [m] */
  along: number;
  /** 経路からの距離 [m] */
  offset: number;
  /** 現在いる区間の進行方位 [度] */
  segmentBearing: number;
};

/**
 * 現在地を経路に射影する。
 * 前回位置 (hint) からの進み具合も加味して、往復区間で反対側に飛ばないようにする。
 */
export function locate(route: Route, p: LatLng, hint?: number): Position {
  const { coords, cum } = route;
  if (coords.length < 2) return { along: 0, offset: coords[0] ? planarDist(coords[0], p) : Infinity, segmentBearing: 0 };

  // 全区間を「経路からの距離 + 前回位置からの進み具合」で評価する。
  // 往復区間で反対側に飛ばず、GPS の更新が飛んで大きく進んでも追従できる。
  // (近道などで誤った区間を選んでも、ずれが大きければリルートで回復する)
  let best: Position = { along: 0, offset: Infinity, segmentBearing: 0 };
  let bestScore = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const { t, dist } = projectOnSegment(coords[i], coords[i + 1], p);
    const along = cum[i] + t * (cum[i + 1] - cum[i]);
    const score = dist + (hint != null ? HINT_WEIGHT * Math.abs(along - hint) : 0);
    if (score < bestScore) {
      bestScore = score;
      best = { along, offset: dist, segmentBearing: bearingDeg(coords[i], coords[i + 1]) };
    }
  }
  return best;
}

export type Guidance = {
  /** 次の曲がり角 (無ければ到着) */
  next: Maneuver;
  /** 次の曲がり角までの距離 [m] */
  distanceToNext: number;
  /** 次の曲がり角のすぐ後 (40 m 以内) に続く曲がり角 */
  then?: Maneuver;
  /** 目的地までの残り距離 [m] */
  remaining: number;
};

/** 現在位置から次の案内を作る */
export function guidance(route: Route, along: number): Guidance {
  const ms = route.maneuvers.filter((m) => m.type !== 'depart');
  const idx = ms.findIndex((m) => m.along > along + 3);
  const i = idx === -1 ? ms.length - 1 : idx;
  const next = ms[i] ?? { type: 'arrive', name: '', bearingAfter: 0, along: route.total };
  const after = ms[i + 1];
  return {
    next,
    distanceToNext: Math.max(0, next.along - along),
    then: after && after.along - next.along < 40 ? after : undefined,
    remaining: Math.max(0, route.total - along),
  };
}

/** 案内の記号 (G2 のフォントで確実に出る ▲▼◀▶● だけ) */
export function maneuverGlyph(m: Maneuver): string {
  if (m.type === 'arrive') return '●';
  const mod = m.modifier ?? 'straight';
  if (mod === 'uturn') return '▼';
  if (mod.includes('left')) return '◀';
  if (mod.includes('right')) return '▶';
  return '▲';
}

/** 案内文 (例: "turn left", "bear right", "arrive") */
export function maneuverText(m: Maneuver): string {
  switch (m.type) {
    case 'arrive':
      return 'arrive';
    case 'depart':
      return `head ${compass8(m.bearingAfter)}`;
    case 'roundabout':
    case 'rotary':
      return 'enter the roundabout';
  }
  switch (m.modifier) {
    case 'left':
    case 'right':
      return `turn ${m.modifier}`;
    case 'slight left':
    case 'slight right':
      return `bear ${m.modifier.split(' ')[1]}`;
    case 'sharp left':
    case 'sharp right':
      return m.modifier;
    case 'uturn':
      return 'make a U-turn';
    default:
      return 'go straight';
  }
}

/** p を線分 a-b に射影 (現在地付近の平面近似)。t: 0〜1, dist: [m] */
function projectOnSegment(a: LatLng, b: LatLng, p: LatLng): { t: number; dist: number } {
  const k = Math.cos((p.lat * Math.PI) / 180) * M_PER_DEG;
  const ax = (a.lng - p.lng) * k, ay = (a.lat - p.lat) * M_PER_DEG;
  const bx = (b.lng - p.lng) * k, by = (b.lat - p.lat) * M_PER_DEG;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return { t, dist: Math.hypot(ax + t * dx, ay + t * dy) };
}

function planarDist(a: LatLng, b: LatLng): number {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180) * M_PER_DEG;
  return Math.hypot((b.lng - a.lng) * k, (b.lat - a.lat) * M_PER_DEG);
}
