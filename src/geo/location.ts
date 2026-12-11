import { AppLocationAccuracy, type AppLocation, type EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { bearingDeg, distanceM, type LatLng } from './geo';

export type Fix = LatLng & {
  /** 精度 [m] */
  accuracy?: number;
  /** 進行方向 [度] (北 = 0)。歩いていて推定できた時だけ入る */
  heading?: number;
  timestamp: number;
};

/** 位置情報の取得元。Even App / ブラウザ / 固定値 (開発用) を切り替える */
export interface LocationProvider {
  readonly kind: 'even-app' | 'browser' | 'mock';
  getOnce(): Promise<Fix | null>;
  /** 継続取得。戻り値で停止 */
  watch(onFix: (fix: Fix) => void): Promise<() => void>;
}

const ONE_SHOT_TIMEOUT_MS = 15_000;
/** 速度がこれ以上なら GPS の heading を信用する [m/s] */
const MIN_SPEED_FOR_HEADING = 0.7;
/** 連続した位置から進行方向を推定するのに必要な移動量 [m] */
const MIN_MOVE_FOR_COURSE = 8;

/** Even App (スマホの GPS) から取得。app.json に location 権限が必要 */
export class EvenAppLocation implements LocationProvider {
  readonly kind = 'even-app';
  constructor(private readonly bridge: EvenAppBridge) {}

  async getOnce(): Promise<Fix | null> {
    const loc = await this.bridge.getAppLocation({
      accuracy: AppLocationAccuracy.High,
      timeoutMs: ONE_SHOT_TIMEOUT_MS,
    });
    return loc ? fromAppLocation(loc) : null;
  }

  async watch(onFix: (fix: Fix) => void): Promise<() => void> {
    const course = new CourseEstimator();
    const unsubscribe = this.bridge.onAppLocationChanged((loc) => onFix(course.apply(fromAppLocation(loc))));
    const ok = await this.bridge.startAppLocationUpdates({
      accuracy: AppLocationAccuracy.High,
      distanceFilter: 3,
      intervalMs: 1000,
    });
    if (!ok) {
      unsubscribe();
      throw new Error('startAppLocationUpdates was rejected (location permission?)');
    }
    return () => {
      unsubscribe();
      void this.bridge.stopAppLocationUpdates().catch(() => {});
    };
  }
}

/** ブラウザ単体で開いた時 (開発用) の navigator.geolocation */
export class BrowserLocation implements LocationProvider {
  readonly kind = 'browser';

  getOnce(): Promise<Fix | null> {
    if (!('geolocation' in navigator)) return Promise.resolve(null);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve(fromGeolocation(p)),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: ONE_SHOT_TIMEOUT_MS, maximumAge: 30_000 },
      );
    });
  }

  async watch(onFix: (fix: Fix) => void): Promise<() => void> {
    const course = new CourseEstimator();
    const id = navigator.geolocation.watchPosition((p) => onFix(course.apply(fromGeolocation(p))), undefined, {
      enableHighAccuracy: true,
    });
    return () => navigator.geolocation.clearWatch(id);
  }
}

/** URL の ?mock=35.681,139.767 で固定位置を返す (シミュレータ確認用) */
export class MockLocation implements LocationProvider {
  readonly kind = 'mock';
  constructor(private readonly at: LatLng) {}

  async getOnce(): Promise<Fix> {
    return { ...this.at, accuracy: 5, timestamp: Date.now() };
  }

  async watch(onFix: (fix: Fix) => void): Promise<() => void> {
    // 北東へゆっくり歩いている体で heading も付ける
    let step = 0;
    const tick = () => {
      step++;
      onFix({ lat: this.at.lat + step * 0.00002, lng: this.at.lng + step * 0.00002, heading: 45, accuracy: 5, timestamp: Date.now() });
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }
}

export function parseMock(search: string): LatLng | null {
  const raw = new URLSearchParams(search).get('mock');
  const m = raw?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

/**
 * 進行方向の推定。
 * GPS の heading は歩いている時しか当てにならないので、速度が出ていなければ
 * 直前の位置からの移動方向で代用する。どちらも無理なら直近の推定値を保持。
 */
class CourseEstimator {
  private anchor: Fix | null = null;
  private lastHeading: number | undefined;

  apply(fix: Fix): Fix {
    if (fix.heading != null) {
      this.lastHeading = fix.heading;
    } else if (this.anchor && distanceM(this.anchor, fix) >= MIN_MOVE_FOR_COURSE) {
      this.lastHeading = bearingDeg(this.anchor, fix);
    }
    if (!this.anchor || distanceM(this.anchor, fix) >= MIN_MOVE_FOR_COURSE) this.anchor = fix;
    return { ...fix, heading: this.lastHeading };
  }
}

function fromAppLocation(loc: AppLocation): Fix {
  const headingOk = loc.heading != null && loc.heading >= 0 && (loc.speed ?? 0) >= MIN_SPEED_FOR_HEADING;
  return {
    lat: loc.latitude,
    lng: loc.longitude,
    accuracy: loc.accuracy,
    heading: headingOk ? loc.heading : undefined,
    timestamp: loc.timestamp ?? Date.now(),
  };
}

function fromGeolocation(p: GeolocationPosition): Fix {
  const { latitude, longitude, accuracy, heading, speed } = p.coords;
  const headingOk = heading != null && !Number.isNaN(heading) && (speed ?? 0) >= MIN_SPEED_FOR_HEADING;
  return {
    lat: latitude,
    lng: longitude,
    accuracy,
    heading: headingOk ? heading : undefined,
    timestamp: p.timestamp,
  };
}
