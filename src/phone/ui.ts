/**
 * スマホ側 (Even App の WebView) の画面。
 * - 状態表示 / カフェ一覧 (タップで眼鏡に案内を出す)
 * - 案内中のカフェの距離と、地図アプリで徒歩ルートを開くリンク
 * - デバッグログ
 */
import { mapLinks } from '../cafes/format';
import type { Cafe } from '../cafes/cafe';
import type { CafeFinder, FinderState } from '../finder';
import { compass8, distanceM, formatDistance, walkMinutes } from '../geo/geo';

const MAX_LOG_LINES = 200;
const $ = (id: string) => document.getElementById(id)!;

export function setStatus(text: string) {
  const el = document.getElementById('status');
  if (el) el.textContent = text;
}

export function log(...args: unknown[]) {
  console.log(...args);
  const el = document.getElementById('log');
  if (!el) return;
  const line = document.createElement('div');
  line.textContent = `${new Date().toLocaleTimeString()}  ${args.map(format).join(' ')}`;
  el.prepend(line);
  while (el.childElementCount > MAX_LOG_LINES) el.lastElementChild?.remove();
}

/** 眼鏡と同じ状態をスマホにも描画する */
export function bindPhoneUi(finder: CafeFinder, opts: { glasses: boolean }) {
  $('refresh').addEventListener('click', () => void finder.refresh());
  $('wider').addEventListener('click', () => void finder.widen());
  $('stop').addEventListener('click', () => finder.onStopRequest?.());

  let listKey = '';
  finder.subscribe((s) => {
    setStatus(statusLine(s, opts.glasses));
    const key = s.cafes.map((c) => c.id).join(',');
    if (key !== listKey) {
      listKey = key;
      renderList(finder, s.cafes);
    }
    renderTarget(s);
  });
}

function statusLine(s: FinderState, glasses: boolean): string {
  const where = glasses ? '' : ' (眼鏡未接続: ブラウザ表示のみ)';
  switch (s.phase) {
    case 'idle':
      return `待機中${where}`;
    case 'locating':
      return `現在地を取得中...${where}`;
    case 'searching':
      return `付近のカフェを検索中...${where}`;
    case 'error':
      return `エラー: ${s.error}${where}`;
    case 'ready':
      return `${s.cafes.length} 件 (半径 ${formatDistance(s.radiusM ?? 0)})${where}`;
  }
}

function renderList(finder: CafeFinder, cafes: Cafe[]) {
  const ul = $('cafes');
  ul.replaceChildren(
    ...cafes.map((c) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cafe';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = c.name;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${formatDistance(c.distanceM)} ${compass8(c.bearingDeg)}${c.openingHours ? ` · ${c.openingHours}` : ''}`;
      btn.append(name, meta);
      btn.addEventListener('click', () => finder.select(c));
      li.append(btn);
      return li;
    }),
  );
}

function renderTarget(s: FinderState) {
  const box = $('target');
  const c = s.target;
  box.hidden = !c;
  if (!c) return;

  $('target-name').textContent = c.name;
  const parts: string[] = [];
  if (s.live) {
    const d = distanceM(s.live, c);
    parts.push(`残り ${formatDistance(d)} (徒歩約 ${walkMinutes(d)} 分)`);
  }
  if (c.address) parts.push(c.address);
  if (c.openingHours) parts.push(`営業時間: ${c.openingHours}`);
  $('target-info').textContent = parts.join('\n');

  const links = mapLinks(c);
  ($('link-google') as HTMLAnchorElement).href = links.google;
  ($('link-apple') as HTMLAnchorElement).href = links.apple;
  ($('link-osm') as HTMLAnchorElement).href = c.osmUrl;
}

function format(v: unknown): string {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
