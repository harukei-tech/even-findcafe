import type { LatLng } from '../geo/geo';
import type { Cafe } from './cafe';
import { errorText } from './http';
import { nominatimCafes } from './nominatim';
import { overpassCafes } from './overpass';

/** 結果が少なければ半径を広げて再検索する [m] */
const RADII_M = [300, 600, 1200, 2400];
const ENOUGH_RESULTS = 8;
export const MAX_RESULTS = 20; // 眼鏡のリストは最大 20 項目

type Source = { name: string; fetch: (here: LatLng, radiusM: number, signal?: AbortSignal) => Promise<Cafe[]> };

/** 上から順に試す。Nominatim は速く安定、Overpass は混雑しがちなので予備 */
const SOURCES: Source[] = [
  { name: 'nominatim', fetch: nominatimCafes },
  { name: 'overpass', fetch: overpassCafes },
];

export async function searchCafes(
  here: LatLng,
  opts: { minRadiusM?: number; log?: (...a: unknown[]) => void; signal?: AbortSignal } = {},
): Promise<{ cafes: Cafe[]; radiusM: number }> {
  const radii = RADII_M.filter((r) => r >= (opts.minRadiusM ?? 0));
  if (radii.length === 0) radii.push(opts.minRadiusM!);

  let cafes: Cafe[] = [];
  let radiusM = radii[0];
  for (radiusM of radii) {
    cafes = await fromAnySource(here, radiusM, opts);
    if (cafes.length >= ENOUGH_RESULTS) break;
  }
  cafes.sort((a, b) => a.distanceM - b.distanceM);
  return { cafes: cafes.slice(0, MAX_RESULTS), radiusM };
}

async function fromAnySource(
  here: LatLng,
  radiusM: number,
  opts: { log?: (...a: unknown[]) => void; signal?: AbortSignal },
): Promise<Cafe[]> {
  const errors: string[] = [];
  for (const source of SOURCES) {
    const started = Date.now();
    try {
      const cafes = dedupe(await source.fetch(here, radiusM, opts.signal));
      opts.log?.(`${source.name}: ${cafes.length} cafes within ${radiusM} m (${Date.now() - started} ms)`);
      return cafes;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      opts.log?.(`${source.name} failed: ${errorText(err)}`);
      errors.push(`${source.name}: ${errorText(err)}`);
    }
  }
  throw new Error(`Cafe search failed (${errors.join(' / ')})`);
}

function dedupe(cafes: Cafe[]): Cafe[] {
  const seen = new Set<string>();
  return cafes.filter((c) => !seen.has(c.id) && seen.add(c.id));
}
