import type { Cafe } from './cafe';

/**
 * 眼鏡にはローマ字名 (name:en 等) を優先して出すか。
 * G2 のファームウェアフォントに無い文字は表示されずに消えるため、
 * 実機で日本語の店名が欠けるようなら true にする。
 */
export const PREFER_LATIN_ON_GLASSES = false;

export function glassesName(cafe: Cafe): string {
  return PREFER_LATIN_ON_GLASSES && cafe.latinName ? cafe.latinName : cafe.name;
}

const utf8 = new TextEncoder();

/** UTF-8 のバイト数で切り詰める (眼鏡のリスト項目は 63 バイトまで) */
export function truncateBytes(s: string, maxBytes: number, ellipsis = '..'): string {
  if (utf8.encode(s).length <= maxBytes) return s;
  const budget = maxBytes - utf8.encode(ellipsis).length;
  let out = '';
  let used = 0;
  for (const ch of s) {
    const n = utf8.encode(ch).length;
    if (used + n > budget) break;
    out += ch;
    used += n;
  }
  return out.trimEnd() + ellipsis;
}

/** 地図アプリで徒歩ルートを開く URL (スマホ側の画面で使う) */
export function mapLinks(cafe: Cafe) {
  const ll = `${cafe.lat},${cafe.lng}`;
  const name = encodeURIComponent(cafe.name);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=walking`,
    apple: `https://maps.apple.com/?daddr=${ll}&dirflg=w&q=${name}`,
    geo: `geo:${ll}?q=${ll}(${name})`,
  };
}
