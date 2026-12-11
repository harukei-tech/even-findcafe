import {
  CreateStartUpPageContainer,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  StartUpPageCreateResult,
  TextContainerUpgrade,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import { normalizeEvent, type InputEvent } from './input';
import { toPageContainer } from './layout';
import type { Screen, ScreenContext } from './screen';

type Logger = (...args: unknown[]) => void;

/**
 * 眼鏡側 UI のランタイム。
 * - 画面スタック (push / pop) の管理
 * - 初回は createStartUpPageContainer、以降は rebuildPageContainer で描画
 * - SDK イベントを InputEvent に正規化して現在の画面へ配送
 */
export class GlassesApp {
  private readonly stack: Screen[] = [];
  private started = false;
  /** 名前 → containerID (現在の画面) */
  private ids = new Map<string, number>();
  /** 眼鏡への描画命令は順番に流す */
  private uiQueue: Promise<unknown> = Promise.resolve();
  /** 入力イベントも1件ずつ処理する */
  private eventQueue: Promise<unknown> = Promise.resolve();
  /** 画面の外 (スマホ側 UI など) から画面遷移させる時にも使う */
  readonly ctx: ScreenContext;
  private readonly extraListeners = new Set<(e: EvenHubEvent) => void>();

  constructor(
    private readonly bridge: EvenAppBridge,
    private readonly log: Logger = console.log,
  ) {
    this.ctx = {
      bridge,
      push: (s) => this.push(s),
      pop: () => this.pop(),
      replace: (s) => this.replace(s),
      rerender: () => this.render(),
      updateText: (name, content, brightness) => this.updateText(name, content, brightness),
      updateImage: (name, data) => this.updateImage(name, data),
      exit: (confirm = true) => this.exit(confirm),
      log: (...a) => this.log(...a),
    };

    bridge.onEvenHubEvent((event) => {
      // 音声 / IMU など生イベントが必要な機能向け
      for (const fn of this.extraListeners) fn(event);

      const input = normalizeEvent(event);
      if (!input) return;
      this.eventQueue = this.eventQueue
        .then(() => this.dispatch(input))
        .catch((err) => this.log('input handler error', err));
    });
  }

  /** ルート画面を表示して起動する */
  async start(root: Screen) {
    this.stack.length = 0;
    this.stack.push(root);
    await this.render();
    await root.onShow?.(this.ctx);
  }

  /** 音声 PCM や IMU など、生の EvenHubEvent を受け取りたい場合に使う */
  onRawEvent(fn: (e: EvenHubEvent) => void): () => void {
    this.extraListeners.add(fn);
    return () => this.extraListeners.delete(fn);
  }

  get current(): Screen | undefined {
    return this.stack[this.stack.length - 1];
  }

  private async dispatch(input: InputEvent) {
    const screen = this.current;
    if (!screen) return;
    if (input.kind !== 'foreground_enter' && input.kind !== 'foreground_exit') {
      this.log(`[${screen.name}] input`, input);
    }
    const handled = await screen.onInput?.(input, this.ctx);
    if (handled) return;

    // 既定動作: ダブルクリックで戻る
    if (input.kind === 'double_click') await this.pop();
  }

  private async push(screen: Screen) {
    await this.current?.onHide?.(this.ctx);
    this.stack.push(screen);
    await this.render();
    await screen.onShow?.(this.ctx);
  }

  private async pop() {
    if (this.stack.length <= 1) {
      await this.exit(true);
      return;
    }
    await this.stack.pop()!.onHide?.(this.ctx);
    await this.render();
    await this.current?.onShow?.(this.ctx);
  }

  private async replace(screen: Screen) {
    await this.stack.pop()?.onHide?.(this.ctx);
    this.stack.push(screen);
    await this.render();
    await screen.onShow?.(this.ctx);
  }

  private async exit(confirm: boolean) {
    // 0: 即終了 / 1: 眼鏡側で終了確認を出す
    await this.enqueue(() => this.bridge.shutDownPageContainer(confirm ? 1 : 0));
  }

  private render(): Promise<void> {
    const screen = this.current;
    if (!screen) return Promise.resolve();

    return this.enqueue(async () => {
      const { page, ids } = toPageContainer(screen.render());
      this.ids = ids;

      if (!this.started) {
        const result = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
        if (result !== StartUpPageCreateResult.success) {
          throw new Error(`createStartUpPageContainer failed: ${StartUpPageCreateResult[result] ?? result}`);
        }
        this.started = true;
      } else {
        const ok = await this.bridge.rebuildPageContainer(page);
        if (!ok) throw new Error(`rebuildPageContainer failed on screen "${screen.name}"`);
      }
    });
  }

  private updateText(name: string, content: string, brightness?: number) {
    return this.enqueue(() => {
      const containerID = this.ids.get(name);
      if (containerID == null) throw new Error(`unknown text container "${name}"`);
      return this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID,
          containerName: name,
          content,
          ...(brightness != null && { textColor: brightness }),
        }),
      );
    });
  }

  private updateImage(name: string, imageData: number[] | Uint8Array) {
    return this.enqueue(async () => {
      const containerID = this.ids.get(name);
      if (containerID == null) throw new Error(`unknown image container "${name}"`);
      const result = await this.bridge.updateImageRawData(
        new ImageRawDataUpdate({ containerID, containerName: name, imageData }),
      );
      return result === ImageRawDataUpdateResult.success;
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.uiQueue.then(task);
    // 失敗しても後続の描画は止めない
    this.uiQueue = next.catch((err) => this.log('glasses UI error', err));
    return next;
  }
}
