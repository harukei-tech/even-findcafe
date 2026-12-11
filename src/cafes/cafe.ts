import { bearingDeg, distanceM, type LatLng } from '../geo/geo';

export type Cafe = {
  /** "node/123" など OSM の要素 ID (データ元が違っても同じ店なら同じ ID) */
  id: string;
  name: string;
  /** name:en など。眼鏡のフォントに無い文字がある時の保険 */
  latinName?: string;
  lat: number;
  lng: number;
  distanceM: number;
  bearingDeg: number;
  openingHours?: string;
  address?: string;
  osmUrl: string;
};

export function makeCafe(
  here: LatLng,
  p: { osmType: string; osmId: number | string; lat: number; lng: number; name: string; latinName?: string; openingHours?: string; address?: string },
): Cafe {
  const pos = { lat: p.lat, lng: p.lng };
  return {
    id: `${p.osmType}/${p.osmId}`,
    name: p.name,
    latinName: p.latinName && p.latinName !== p.name ? p.latinName : undefined,
    lat: p.lat,
    lng: p.lng,
    distanceM: distanceM(here, pos),
    bearingDeg: bearingDeg(here, pos),
    openingHours: p.openingHours,
    address: p.address,
    osmUrl: `https://www.openstreetmap.org/${p.osmType}/${p.osmId}`,
  };
}

/** OSM タグからローマ字名を拾う */
export function latinNameOf(tags: Record<string, string | undefined>): string | undefined {
  return tags['name:en'] ?? tags['brand:en'] ?? tags['name:ja-Latn'] ?? tags['name:ja_rm'];
}

/** 円の半径 r [m] を囲む矩形 */
export function boundingBox({ lat, lng }: LatLng, r: number) {
  const dLat = r / 111_320;
  const dLng = r / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng };
}
