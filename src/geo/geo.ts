/**
 * 位置計算まわりの純粋関数 (SDK 非依存なのでテストしやすい)。
 */

export type LatLng = { lat: number; lng: number };

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** 2点間の距離 [m] (haversine) */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** a から見た b の方位角 [度]。北 = 0、時計回り、0〜360 */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeDeg(toDeg(Math.atan2(y, x)));
}

/** 0〜360 に正規化 */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 進行方向 heading から見た目標方位 bearing の相対角 [度]。-180〜180、右が正 */
export function relativeDeg(bearing: number, heading: number): number {
  const d = normalizeDeg(bearing - heading);
  return d > 180 ? d - 360 : d;
}

const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** 8方位の略号 (N / NE / ...) */
export function compass8(deg: number): string {
  return COMPASS_8[Math.round(normalizeDeg(deg) / 45) % 8];
}

/** 相対角を時計の文字盤で表す (12 時 = 正面)。1〜12 */
export function clockDirection(relative: number): number {
  const h = Math.round(normalizeDeg(relative) / 30) % 12;
  return h === 0 ? 12 : h;
}

/** 距離の表示 (例: "85 m", "1.2 km") */
export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}

/** 徒歩の所要時間 [分] (80 m/分, 最低 1 分) */
export function walkMinutes(m: number): number {
  return Math.max(1, Math.round(m / 80));
}

/**
 * 相対角を眼鏡用の横長インジケータにする。
 * 正面 ±90° を SLOTS 個のマスに割り当て、目標の位置に ▲ を置く。
 * 範囲外なら左右の矢印で「振り向け」を示す。
 * (G2 のファームウェアフォントで確実に出る ▲◀▶─ だけを使う)
 */
export function directionStrip(relative: number, slots = 17): string {
  if (relative < -90) return '◀◀  turn left';
  if (relative > 90) return 'turn right  ▶▶';
  const half = (slots - 1) / 2;
  const pos = Math.round(half + (relative / 90) * half);
  const cells = Array.from({ length: slots }, (_, i) => (i === pos ? '▲' : '─'));
  return `◀ ${cells.join('')} ▶`;
}
