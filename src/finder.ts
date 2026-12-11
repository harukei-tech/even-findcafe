import type { Cafe } from './cafes/cafe';
import { searchCafes } from './cafes/search';
import type { Fix, LocationProvider } from './geo/location';

export type Phase = 'idle' | 'locating' | 'searching' | 'ready' | 'error';

export type FinderState = {
  phase: Phase;
  error?: string;
  here?: Fix;
  cafes: Cafe[];
  radiusM?: number;
  /** 案内中のカフェ */
  target?: Cafe;
  /** 案内中の最新位置 */
  live?: Fix;
};

type Listener = (s: FinderState) => void;

/**
 * アプリの状態と操作 (現在地取得 → 検索 → 選択 → 追跡)。
 * 眼鏡の画面とスマホの画面の両方がここを購読する。
 */
export class CafeFinder {
  private state: FinderState = { phase: 'idle', cafes: [] };
  private readonly listeners = new Set<Listener>();
  private searchAbort: AbortController | null = null;
  private stopWatch: (() => void) | null = null;
  /** select() で案内開始を要求された時に呼ばれる (眼鏡の画面遷移用) */
  onNavigateRequest: ((cafe: Cafe) => void) | null = null;
  /** スマホ側の「案内を終了」で呼ばれる */
  onStopRequest: (() => void) | null = null;

  constructor(
    readonly location: LocationProvider,
    private readonly log: (...a: unknown[]) => void = console.log,
  ) {}

  get snapshot(): FinderState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<FinderState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  /** 現在地を取り直して検索。minRadiusM で最小半径を指定 (「もっと広く」用) */
  async refresh(minRadiusM?: number): Promise<void> {
    this.searchAbort?.abort();
    const abort = new AbortController();
    this.searchAbort = abort;

    try {
      this.set({ phase: 'locating', error: undefined });
      const here = (await this.location.getOnce()) ?? null;
      if (abort.signal.aborted) return;
      if (!here) throw new Error('Could not get current location. Check location permission / GPS.');
      this.log(`location (${this.location.kind}): ${here.lat.toFixed(5)}, ${here.lng.toFixed(5)} ±${Math.round(here.accuracy ?? 0)}m`);

      this.set({ phase: 'searching', here });
      const { cafes, radiusM } = await searchCafes(here, { minRadiusM, log: this.log, signal: abort.signal });
      if (abort.signal.aborted) return;
      this.set({ phase: 'ready', cafes, radiusM });
    } catch (err) {
      if (abort.signal.aborted) return;
      this.log('refresh failed', err);
      this.set({ phase: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** 次に広い半径で再検索 */
  widen(): Promise<void> {
    return this.refresh((this.state.radiusM ?? 500) * 2);
  }

  /** カフェを選んで案内を開始 (スマホ側から呼ばれた時は眼鏡にも案内画面を出す) */
  select(cafe: Cafe) {
    this.set({ target: cafe });
    this.onNavigateRequest?.(cafe);
  }

  /** 案内画面が表示されている間だけ位置を追跡する */
  async startTracking(target: Cafe, onFix: (fix: Fix) => void): Promise<void> {
    this.stopTracking();
    this.set({ target });
    const stop = await this.location.watch((fix) => {
      this.set({ live: fix });
      onFix(fix);
    });
    // await 中に stopTracking() が呼ばれていたら即止める
    if (this.state.target !== target) stop();
    else this.stopWatch = stop;
  }

  stopTracking() {
    this.stopWatch?.();
    this.stopWatch = null;
    if (this.state.target || this.state.live) this.set({ target: undefined, live: undefined });
  }
}
