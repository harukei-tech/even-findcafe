import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import type { InputEvent } from './input';
import type { PageLayout } from './layout';

/** 画面から使える操作 */
export interface ScreenContext {
  readonly bridge: EvenAppBridge;
  /** 新しい画面をスタックに積んで表示 */
  push(screen: Screen): Promise<void>;
  /** 1つ前の画面に戻る。ルート画面なら終了確認を出す */
  pop(): Promise<void>;
  /** 現在の画面を置き換える */
  replace(screen: Screen): Promise<void>;
  /** render() をやり直して画面全体を再構築する */
  rerender(): Promise<void>;
  /** テキストコンテナの中身だけを差し替える (再構築より軽くチラつかない) */
  updateText(name: string, content: string, brightness?: number): Promise<boolean>;
  /** 画像コンテナに 4bit グレースケール等の生データを送る */
  updateImage(name: string, imageData: number[] | Uint8Array): Promise<boolean>;
  /** アプリを終了する。confirm=true なら眼鏡側に終了確認を出す */
  exit(confirm?: boolean): Promise<void>;
  /** スマホ側ログ (index.html) にも出るログ */
  log(...args: unknown[]): void;
}

/**
 * 眼鏡に表示する1画面。
 * 新しい機能はこのインターフェースを実装したクラスを src/screens/ に追加して作る。
 */
export interface Screen {
  /** ログ等に出す名前 */
  readonly name: string;
  /** 表示内容を返す。状態が変わったら ctx.rerender() か ctx.updateText() を呼ぶ */
  render(): PageLayout;
  /** 表示された直後 (push / pop で戻ってきた時も呼ばれる) */
  onShow?(ctx: ScreenContext): void | Promise<void>;
  /** 非表示になる直前 (別画面を push / 自分が pop される時) */
  onHide?(ctx: ScreenContext): void | Promise<void>;
  /**
   * 入力イベント。true を返すと処理済み扱い。
   * false / undefined の場合、double_click は既定動作 (pop) になる。
   */
  onInput?(event: InputEvent, ctx: ScreenContext): boolean | void | Promise<boolean | void>;
}
