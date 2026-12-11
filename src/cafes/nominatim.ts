import type { LatLng } from '../geo/geo';
import { boundingBox, latinNameOf, makeCafe, type Cafe } from './cafe';
import { fetchJson } from './http';

/**
 * OpenStreetMap 公式の検索サービス Nominatim でカフェを探す (メインのデータ元)。
 * 利用規約: 1 秒に 1 リクエストまで / 大量・機械的な利用は禁止
 * https://operations.osmfoundation.org/policies/nominatim/
 */
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
/** Nominatim が一度に返す件数の上限 */
export const NOMINATIM_MAX = 40;
const TIMEOUT_MS = 8_000;
const MIN_INTERVAL_MS = 1_100;

type NominatimPlace = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
  namedetails?: Record<string, string> | null;
};

let lastRequestAt = 0;

export async function nominatimCafes(here: LatLng, radiusM: number, signal?: AbortSignal): Promise<Cafe[]> {
  // 1 秒 1 リクエストの規約を守る
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();

  const b = boundingBox(here, radiusM);
  const params = new URLSearchParams({
    amenity: 'cafe',
    format: 'jsonv2',
    limit: String(NOMINATIM_MAX),
    bounded: '1',
    viewbox: [b.west, b.north, b.east, b.south].map((v) => v.toFixed(6)).join(','),
    extratags: '1',
    namedetails: '1',
    addressdetails: '1',
  });
  const places = await fetchJson<NominatimPlace[]>(`${NOMINATIM_URL}?${params}`, {}, TIMEOUT_MS, signal);

  return places
    .map((p) => {
      const tags = { ...p.namedetails, ...p.extratags };
      const name = p.name || tags.name || tags.brand;
      if (!name) return null;
      return makeCafe(here, {
        osmType: p.osm_type,
        osmId: p.osm_id,
        lat: Number(p.lat),
        lng: Number(p.lon),
        name,
        latinName: latinNameOf(tags),
        openingHours: tags.opening_hours,
        address: formatAddress(p.address, name),
      });
    })
    .filter((c): c is Cafe => c != null && c.distanceM <= radiusM);
}

function formatAddress(a: Record<string, string> | undefined, name: string): string | undefined {
  if (!a) return undefined;
  // 駅構内の店などは road に店名が入っていることがあるので除く
  const parts = [a.city ?? a.town ?? a.village, a.quarter ?? a.suburb, a.neighbourhood, a.road].filter((v) => v && v !== name);
  return parts.length ? [...new Set(parts)].join(' ') : undefined;
}
