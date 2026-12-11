import { fetchJson } from '../cafes/http';
import type { LatLng } from '../geo/geo';
import { buildRoute, type RawStep, type Route } from './route';

/**
 * 徒歩ルートの取得。FOSSGIS が運営する公開 OSRM サーバー (OpenStreetMap ベース、API キー不要、CORS 対応)。
 * 利用規約: 個人・少量の利用向け https://routing.openstreetmap.de/about.html
 * app.json の network whitelist にも載せること。
 */
export const OSRM_FOOT_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const TIMEOUT_MS = 10_000;

type OsrmResponse = {
  code: string;
  message?: string;
  routes?: {
    duration: number;
    geometry: { coordinates: [number, number][] };
    legs: { steps: RawStep[] }[];
  }[];
};

export async function fetchWalkingRoute(from: LatLng, to: LatLng, signal?: AbortSignal): Promise<Route> {
  const pts = [from, to].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const url = `${OSRM_FOOT_URL}/${pts}?overview=full&geometries=geojson&steps=true`;
  const res = await fetchJson<OsrmResponse>(url, {}, TIMEOUT_MS, signal);
  const r = res.routes?.[0];
  if (res.code !== 'Ok' || !r) throw new Error(`route: ${res.code} ${res.message ?? ''}`.trim());
  return buildRoute(
    r.geometry.coordinates,
    r.legs.flatMap((l) => l.steps),
    r.duration,
  );
}
