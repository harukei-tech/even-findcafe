import { glassesName, truncateBytes } from '../cafes/format';
import type { Cafe } from '../cafes/cafe';
import type { CafeFinder, FinderState } from '../finder';
import { compass8, formatDistance } from '../geo/geo';
import type { InputEvent } from '../glasses/input';
import { DISPLAY_HEIGHT, DISPLAY_WIDTH, LIMITS, fullText, type PageLayout } from '../glasses/layout';
import type { Screen, ScreenContext } from '../glasses/screen';
import { NavigateScreen } from './navigate';

const MENU_REFRESH = 1;
const MENU_WIDER = 2;
const MENU_EXIT = 3;

/**
 * ルート画面: 付近のカフェ一覧。
 * - 表示時に未検索なら現在地取得 → 検索
 * - リストをタップでそのカフェへの案内画面へ
 * - 長押しメニュー: 再検索 / 範囲を広げる / 終了
 */
export class CafeListScreen implements Screen {
  readonly name = 'cafe-list';
  private unsubscribe: (() => void) | null = null;
  /** 今表示しているリスト (タップされた index の解決用) */
  private shown: Cafe[] = [];
  /** 直近に描画した状態のキー。同じなら再描画しない */
  private renderedKey = '';

  constructor(private readonly finder: CafeFinder) {}

  render(): PageLayout {
    const s = this.finder.snapshot;
    this.renderedKey = keyOf(s);
    const menu = [
      { id: MENU_REFRESH, label: 'Search again' },
      { id: MENU_WIDER, label: 'Search wider' },
      { id: MENU_EXIT, label: 'Exit' },
    ];

    if (s.phase !== 'ready' || s.cafes.length === 0) {
      this.shown = [];
      return { containers: [fullText('body', statusText(s), { capture: true })], menu };
    }

    this.shown = s.cafes.slice(0, LIMITS.maxListItems);
    return {
      containers: [
        {
          type: 'text',
          name: 'title',
          content: `Cafes nearby  (${this.shown.length} within ${formatDistance(s.radiusM ?? 0)})`,
          x: 12,
          y: 2,
          width: DISPLAY_WIDTH - 24,
          height: 36,
          brightness: 3,
        },
        {
          type: 'list',
          name: 'cafes',
          items: this.shown.map(listItem),
          x: 8,
          y: 38,
          width: DISPLAY_WIDTH - 16,
          height: DISPLAY_HEIGHT - 40,
          capture: true,
        },
      ],
      menu,
    };
  }

  onShow(ctx: ScreenContext) {
    this.unsubscribe = this.finder.subscribe((s) => {
      if (keyOf(s) !== this.renderedKey) void ctx.rerender();
    });
    if (this.finder.snapshot.phase === 'idle') void this.finder.refresh();
  }

  onHide() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  async onInput(event: InputEvent, ctx: ScreenContext) {
    const { phase } = this.finder.snapshot;
    switch (event.kind) {
      case 'click': {
        if (event.listIndex != null && this.shown[event.listIndex]) {
          await ctx.push(new NavigateScreen(this.finder, this.shown[event.listIndex]));
        } else if (phase === 'error' || phase === 'ready') {
          void this.finder.refresh(); // エラー / 0 件の画面でタップ → 再試行
        }
        return true;
      }
      case 'menu':
        if (event.itemId === MENU_REFRESH) void this.finder.refresh();
        if (event.itemId === MENU_WIDER) void this.finder.widen();
        if (event.itemId === MENU_EXIT) await ctx.exit(true);
        return true;
      default:
        return false;
    }
  }
}

function keyOf(s: FinderState) {
  return `${s.phase}|${s.radiusM}|${s.cafes.map((c) => c.id).join(',')}|${s.error ?? ''}`;
}

/** 例: "Blue Bottle Coffee   320 m NE" (63 バイト以内) */
function listItem(c: Cafe): string {
  const suffix = `  ${formatDistance(c.distanceM)} ${compass8(c.bearingDeg)}`;
  return truncateBytes(glassesName(c), LIMITS.maxListItemBytes - suffix.length) + suffix;
}

function statusText(s: FinderState): string {
  const hint = '\n\n\nhold: menu   double tap: exit';
  switch (s.phase) {
    case 'idle':
    case 'locating':
      return `\n  Getting your location...${hint}`;
    case 'searching':
      return `\n  Searching cafes nearby...${hint}`;
    case 'error':
      return `\n  Error\n  ${truncateBytes(s.error ?? '', 240)}\n\n  tap: retry${hint}`;
    case 'ready':
      return `\n  No cafes found within ${formatDistance(s.radiusM ?? 0)}.\n\n  tap: retry   hold: "Search wider"${hint}`;
  }
}
