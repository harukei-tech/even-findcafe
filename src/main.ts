import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { CafeFinder } from './finder';
import { BrowserLocation, EvenAppLocation, MockLocation, parseMock, type LocationProvider } from './geo/location';
import { GlassesApp } from './glasses/app';
import { bindPhoneUi, log, setStatus } from './phone/ui';
import { CafeListScreen } from './screens/cafe-list';
import { NavigateScreen } from './screens/navigate';
import './style.css';

const BRIDGE_TIMEOUT_MS = 5000;

async function main() {
  setStatus('Even App に接続中...');
  const bridge = await withTimeout(waitForEvenAppBridge(), BRIDGE_TIMEOUT_MS);
  const finder = new CafeFinder(pickLocation(bridge), log);
  log(`location source: ${finder.location.kind}`);

  if (!bridge) {
    // Even App の外 (普通のブラウザ) で開いた時: スマホ側の画面だけで動かす
    log('bridge not available (plain browser?)');
    finder.onNavigateRequest = (cafe) => void finder.startTracking(cafe, () => {}).catch((e) => log(e));
    finder.onStopRequest = () => finder.stopTracking();
    bindPhoneUi(finder, { glasses: false });
    await finder.refresh();
    return;
  }

  bridge.onLaunchSource((source) => log('launch source:', source));

  const app = new GlassesApp(bridge, log);
  const root = new CafeListScreen(finder);

  // スマホでカフェをタップ → 眼鏡に案内画面を出す (案内中なら差し替え)
  finder.onNavigateRequest = (cafe) => {
    const next = new NavigateScreen(finder, cafe);
    void (app.current instanceof NavigateScreen ? app.ctx.replace(next) : app.ctx.push(next));
  };
  finder.onStopRequest = () => {
    if (app.current instanceof NavigateScreen) void app.ctx.pop();
  };

  bindPhoneUi(finder, { glasses: true });
  await app.start(root); // 表示時に検索が始まる
  log('started');

  if (import.meta.env.DEV) Object.assign(window, { bridge, app, finder });
}

/** ?mock=lat,lng があれば固定位置、Even App 内ならスマホの GPS、それ以外はブラウザの位置情報 */
function pickLocation(bridge: EvenAppBridge | null): LocationProvider {
  const mock = parseMock(location.search);
  if (mock) return new MockLocation(mock);
  return bridge ? new EvenAppLocation(bridge) : new BrowserLocation();
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

main().catch((err) => {
  setStatus('起動に失敗しました');
  log(err);
});
