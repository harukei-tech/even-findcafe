import { glassesName, truncateBytes } from '../cafes/format';
import type { Cafe } from '../cafes/cafe';
import type { CafeFinder } from '../finder';
import {
  bearingDeg,
  clockDirection,
  compass8,
  directionStrip,
  distanceM,
  formatDistance,
  relativeDeg,
  walkMinutes,
} from '../geo/geo';
import type { Fix } from '../geo/location';
import type { InputEvent } from '../glasses/input';
import { LIMITS, fullText, type PageLayout } from '../glasses/layout';
import type { Screen, ScreenContext } from '../glasses/screen';
import { fetchWalkingRoute } from '../route/osrm';
import { guidance, locate, maneuverGlyph, maneuverText, type Maneuver, type Route } from '../route/route';

const MENU_MODE = 1;
const MENU_REROUTE = 2;
const MENU_STOP = 3;

/** この距離 [m] 以内で到着扱い (GPS 誤差が大きい時はその分広げる) */
const ARRIVAL_M = 20;
/** 経路からこれ以上離れたら (GPS 誤差も加味) ルートを引き直す [m] */
const OFF_ROUTE_M = 35;
/** 連続何回ずれたらリルートするか (GPS の一瞬の飛びを無視する) */
const OFF_ROUTE_FIXES = 2;
const MIN_REROUTE_INTERVAL_MS = 15_000;
const RETRY_FAILED_ROUTE_MS = 30_000;

type Mode = 'route' | 'compass' | 'details';
const NEXT_MODE: Record<Mode, Mode> = { route: 'compass', compass: 'details', details: 'route' };
const HINT: Record<Mode, string> = {
  route: 'tap: compass   double tap: back',
  compass: 'tap: info   double tap: back',
  details: 'tap: route   double tap: back',
};

/**
 * 選んだカフェへの徒歩ナビ。
 *
 * Even Hub SDK には純正ナビ (Even App の Navigation) を呼び出す API / ディープリンクが無いため、
 * 徒歩ルート (OSRM) を取得して、眼鏡上で曲がり角ごとに案内する。
 * - route:   次の曲がり角までの距離と向き。経路を外れたら自動でルートを引き直す
 * - compass: 目的地までの直線距離と方向 (ルートが取れない時の予備)
 * - details: 住所・営業時間
 */
export class NavigateScreen implements Screen {
  readonly name = 'navigate';
  private mode: Mode = 'route';
  private last: Fix | null = null;
  private lastText = '';
  private ctx: ScreenContext | null = null;

  private route: Route | null = null;
  private routeState: 'idle' | 'loading' | 'ok' | 'failed' = 'idle';
  private routeError = '';
  private routeFetchedAt = 0;
  private routeAbort: AbortController | null = null;
  /** 経路上の現在位置 (始点からの距離) */
  private along: number | undefined;
  private offRouteCount = 0;

  constructor(
    private readonly finder: CafeFinder,
    private readonly cafe: Cafe,
  ) {}

  render(): PageLayout {
    this.lastText = this.text();
    return {
      containers: [fullText('body', this.lastText, { capture: true })],
      menu: [
        { id: MENU_MODE, label: 'Route / Compass / Info' },
        { id: MENU_REROUTE, label: 'Recalculate route' },
        { id: MENU_STOP, label: 'Stop navigation' },
      ],
    };
  }

  async onShow(ctx: ScreenContext) {
    this.ctx = ctx;
    await this.track();
  }

  onHide() {
    this.ctx = null;
    this.routeAbort?.abort();
    this.finder.stopTracking();
  }

  async onInput(event: InputEvent, ctx: ScreenContext) {
    switch (event.kind) {
      case 'click':
        this.mode = NEXT_MODE[this.mode];
        await this.refresh();
        return true;
      case 'menu':
        if (event.itemId === MENU_MODE) {
          this.mode = NEXT_MODE[this.mode];
          await this.refresh();
        }
        if (event.itemId === MENU_REROUTE && this.last) void this.loadRoute(this.last);
        if (event.itemId === MENU_STOP) await ctx.pop();
        return true;
      case 'foreground_enter':
        // バックグラウンド中に WebView が止まると位置の購読も止まるので張り直す
        await this.track();
        return true;
      default:
        return false;
    }
  }

  private async track() {
    try {
      await this.finder.startTracking(this.cafe, (fix) => this.onFix(fix));
    } catch (err) {
      this.ctx?.log('tracking failed', err);
      await this.ctx?.updateText('body', `\n  Location updates unavailable.\n  ${String(err)}\n\n  double tap: back`);
    }
  }

  private onFix(fix: Fix) {
    this.last = fix;
    const now = Date.now();

    if (this.routeState === 'idle' || (this.routeState === 'failed' && now - this.routeFetchedAt > RETRY_FAILED_ROUTE_MS)) {
      void this.loadRoute(fix);
    } else if (this.route && this.routeState === 'ok') {
      const pos = locate(this.route, fix, this.along);
      const limit = Math.max(OFF_ROUTE_M, (fix.accuracy ?? 0) + 15);
      if (pos.offset > limit) {
        this.offRouteCount++;
        if (this.offRouteCount >= OFF_ROUTE_FIXES && now - this.routeFetchedAt > MIN_REROUTE_INTERVAL_MS) {
          this.ctx?.log(`off route by ${Math.round(pos.offset)} m, rerouting`);
          void this.loadRoute(fix);
        }
      } else {
        this.offRouteCount = 0;
        this.along = pos.along;
      }
    }
    void this.refresh();
  }

  private async loadRoute(from: Fix) {
    this.routeAbort?.abort();
    const abort = new AbortController();
    this.routeAbort = abort;
    this.routeState = 'loading';
    this.routeFetchedAt = Date.now();
    void this.refresh();
    try {
      const route = await fetchWalkingRoute(from, this.cafe, abort.signal);
      if (abort.signal.aborted) return;
      this.route = route;
      this.routeState = 'ok';
      this.along = undefined;
      this.offRouteCount = 0;
      this.ctx?.log(`route: ${Math.round(route.total)} m, ${route.maneuvers.length} steps`);
      if (this.last) this.along = locate(route, this.last).along;
    } catch (err) {
      if (abort.signal.aborted) return;
      this.routeState = 'failed';
      this.routeError = err instanceof Error ? err.message : String(err);
      this.ctx?.log('route failed', err);
    }
    await this.refresh();
  }

  /** 表示が変わる時だけ眼鏡に送る (BLE 帯域節約 + チラつき防止) */
  private async refresh() {
    const text = this.text();
    if (!this.ctx || text === this.lastText) return;
    this.lastText = text;
    await this.ctx.updateText('body', text);
  }

  private text(): string {
    // 長い店名で案内部分が押し出されないよう 1〜2 行に収める
    const title = `▶ ${truncateBytes(glassesName(this.cafe), 72)}`;
    const body = this.bodyLines();
    return truncateBytes([title, '', ...body].join('\n'), LIMITS.maxTextBytes);
  }

  private bodyLines(): string[] {
    if (this.mode === 'details') return [...this.detailLines(), '', HINT.details];

    const fix = this.last;
    if (!fix) return ['  Getting your location...', '', '', HINT[this.mode]];

    const dist = distanceM(fix, this.cafe);
    const remainingOnRoute = this.route && this.along != null ? this.route.total - this.along : Infinity;
    if (dist <= Math.max(ARRIVAL_M, Math.min(fix.accuracy ?? 0, 40)) || remainingOnRoute < 10) {
      return ['  ● You have arrived!', `  ${formatDistance(dist)} away`, '', 'double tap: back to list'];
    }

    if (this.mode === 'route') {
      const lines = this.routeLines(fix);
      if (lines) return [...lines, HINT.route];
      // ルートが無い間は方向だけ出しておく
      const status =
        this.routeState === 'failed'
          ? `  (route unavailable: ${truncateBytes(this.routeError, 60)})`
          : '  Calculating walking route...';
      return [status, ...this.compassLines(fix), '', HINT.route];
    }
    return [...this.compassLines(fix), '', HINT.compass];
  }

  /** 曲がり角案内。ルートが無ければ null */
  private routeLines(fix: Fix): string[] | null {
    if (!this.route || this.along == null) return null;
    const pos = locate(this.route, fix, this.along);
    const g = guidance(this.route, this.along);

    const lines = [`  ${maneuverGlyph(g.next)}  ${distancePrefix(g.distanceToNext, g.next)}${maneuverText(g.next)}`];
    if (g.next.type !== 'arrive' && g.next.name) lines.push(`     onto ${truncateBytes(g.next.name, 48)}`);
    if (g.then) lines.push(`     then ${maneuverGlyph(g.then)} ${maneuverText(g.then)}`);
    lines.push('');

    if (this.offRouteCount > 0 || this.routeState === 'loading') {
      lines.push(this.routeState === 'loading' ? '  Off route - recalculating...' : '  Off route?');
    } else if (fix.heading != null) {
      // 今いる区間の進むべき方向が、自分の進行方向から見てどちらか
      lines.push(`  ${directionStrip(relativeDeg(pos.segmentBearing, fix.heading))}`);
    } else {
      lines.push(`  head ${compass8(pos.segmentBearing)}   (walk to get heading)`);
    }
    lines.push(`  ${formatDistance(g.remaining)} left   about ${walkMinutes(g.remaining)} min${gpsNote(fix)}`);
    return lines;
  }

  /** 目的地までの直線距離と方向 */
  private compassLines(fix: Fix): string[] {
    const dist = distanceM(fix, this.cafe);
    const bearing = bearingDeg(fix, this.cafe);
    const head = `  ${formatDistance(dist)} straight-line   about ${walkMinutes(dist)} min${gpsNote(fix)}`;
    const dir = `  ${compass8(bearing)} (${Math.round(bearing)}°)`;
    if (fix.heading == null) return [head, `${dir}   - walk a few steps to get heading`];
    const rel = relativeDeg(bearing, fix.heading);
    const ahead = Math.abs(rel) <= 15 ? 'straight ahead' : `at ${clockDirection(rel)} o'clock`;
    return [head, `${dir}   ${ahead}`, '', `  ${directionStrip(rel)}`];
  }

  private detailLines(): string[] {
    const c = this.cafe;
    const lines: string[] = [];
    if (c.latinName && c.latinName !== glassesName(c)) lines.push(`  ${c.latinName}`);
    if (c.address) lines.push(`  ${c.address}`);
    lines.push(`  Hours: ${c.openingHours ?? 'unknown'}`);
    if (this.route) lines.push(`  Route: ${formatDistance(this.route.total)}, ${Math.max(0, this.route.maneuvers.length - 2)} turns`);
    return lines;
  }
}

/** "in 70 m " / "now " */
function distancePrefix(d: number, m: Maneuver): string {
  if (m.type === 'arrive') return `in ${formatDistance(d)}  `;
  return d < 15 ? 'now  ' : `in ${formatDistance(d)}  `;
}

function gpsNote(fix: Fix): string {
  return fix.accuracy != null && fix.accuracy > 30 ? `   (GPS ±${Math.round(fix.accuracy)} m)` : '';
}
