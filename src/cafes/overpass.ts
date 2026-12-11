import type { LatLng } from '../geo/geo';
import { latinNameOf, makeCafe, type Cafe } from './cafe';
import { errorText, fetchJson } from './http';

/**
 * Overpass API (OpenStreetMap) でカフェを探す (Nominatim が使えない時の予備)。
 * 公開サーバーは混雑で 502 / 504 / 無応答になりがちなので、全サーバーへ同時に投げて
 * 最初に返ってきた結果を使う。
 *
 * ここに並べた URL は app.json の network whitelist にも載せること。
 */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const TIMEOUT_MS = 20_000;

type OverpassElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

export async function overpassCafes(here: LatLng, radiusM: number, signal?: AbortSignal): Promise<Cafe[]> {
  const ql = buildQuery(here, radiusM);
  // 最初に成功したサーバーを採用し、残りは打ち切る
  const race = new AbortController();
  const onAbort = () => race.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const elements = await Promise.any(
      OVERPASS_ENDPOINTS.map((url) =>
        fetchJson<{ elements?: OverpassElement[] }>(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ data: ql }),
          },
          TIMEOUT_MS,
          race.signal,
        )
          .then((json) => json.elements ?? [])
          .catch((err: unknown) => {
            throw new Error(`${new URL(url).host}: ${errorText(err)}`);
          }),
      ),
    );
    return toCafes(here, elements);
  } catch (err) {
    if (err instanceof AggregateError) {
      throw new Error(`Overpass: ${err.errors.map(errorText).join(', ')}`);
    }
    throw err;
  } finally {
    race.abort();
    signal?.removeEventListener('abort', onAbort);
  }
}

export function buildQuery({ lat, lng }: LatLng, radiusM: number): string {
  const around = `around:${radiusM},${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `[out:json][timeout:15];nwr["amenity"="cafe"](${around});out center tags 80;`;
}

export function toCafes(here: LatLng, elements: OverpassElement[]): Cafe[] {
  const cafes: Cafe[] = [];
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (lat == null || lng == null) continue;
    const tags = el.tags ?? {};
    const name = tags.name ?? tags.brand ?? tags['name:en'];
    if (!name) continue; // 名前の無い POI は案内先として使いにくいので除外
    cafes.push(
      makeCafe(here, {
        osmType: el.type,
        osmId: el.id,
        lat,
        lng,
        name,
        latinName: latinNameOf(tags),
        openingHours: tags.opening_hours,
        address: formatAddress(tags),
      }),
    );
  }
  return cafes;
}

function formatAddress(tags: Record<string, string>): string | undefined {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [
    tags['addr:province'],
    tags['addr:city'],
    tags['addr:quarter'],
    tags['addr:neighbourhood'],
    tags['addr:street'],
    [tags['addr:block_number'], tags['addr:housenumber']].filter(Boolean).join('-'),
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}
