import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';

/**
 * 眼鏡からの入力を、アプリが扱いやすい形に正規化したもの。
 *
 * SDK の生イベント (listEvent / textEvent / sysEvent / menuItemClickEvent) は
 * 来る場所がバラバラなので、ここで1種類にまとめる。
 */
export type InputEvent =
  | { kind: 'click'; listIndex?: number; listItem?: string; containerName?: string }
  | { kind: 'double_click'; containerName?: string }
  | { kind: 'up'; listIndex?: number; containerName?: string }
  | { kind: 'down'; listIndex?: number; containerName?: string }
  | { kind: 'long_press' }
  | { kind: 'long_press_release' }
  | { kind: 'menu'; itemId: number }
  | { kind: 'foreground_enter' }
  | { kind: 'foreground_exit' }
  | { kind: 'system_exit' };

/** 音声 / IMU は頻度が高いので InputEvent には含めず、別経路で扱う */
export function normalizeEvent(event: EvenHubEvent): InputEvent | null {
  if (event.menuItemClickEvent?.itemID != null) {
    return { kind: 'menu', itemId: event.menuItemClickEvent.itemID };
  }

  if (event.listEvent) {
    const e = event.listEvent;
    // protobuf の既定値 (CLICK_EVENT = 0) は JSON 上で省略されることがあるため undefined はクリック扱い
    const type = e.eventType ?? OsEventTypeList.CLICK_EVENT;
    const common = { listIndex: e.currentSelectItemIndex ?? 0, containerName: e.containerName };
    switch (type) {
      case OsEventTypeList.CLICK_EVENT:
        return { kind: 'click', ...common, listItem: e.currentSelectItemName };
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        return { kind: 'double_click', containerName: e.containerName };
      case OsEventTypeList.SCROLL_TOP_EVENT:
        return { kind: 'up', ...common };
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        return { kind: 'down', ...common };
      default:
        return fromSysType(type);
    }
  }

  if (event.textEvent) {
    const e = event.textEvent;
    const type = e.eventType ?? OsEventTypeList.CLICK_EVENT;
    const containerName = e.containerName;
    switch (type) {
      case OsEventTypeList.CLICK_EVENT:
        return { kind: 'click', containerName };
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        return { kind: 'double_click', containerName };
      case OsEventTypeList.SCROLL_TOP_EVENT:
        return { kind: 'up', containerName };
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        return { kind: 'down', containerName };
      default:
        return fromSysType(type);
    }
  }

  if (event.sysEvent) {
    const type = event.sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
    switch (type) {
      case OsEventTypeList.CLICK_EVENT:
        return { kind: 'click' };
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        return { kind: 'double_click' };
      case OsEventTypeList.SCROLL_TOP_EVENT:
        return { kind: 'up' };
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        return { kind: 'down' };
      default:
        return fromSysType(type);
    }
  }

  return null;
}

function fromSysType(type: OsEventTypeList): InputEvent | null {
  switch (type) {
    case OsEventTypeList.LONG_PRESS_EVENT:
      return { kind: 'long_press' };
    case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
      return { kind: 'long_press_release' };
    case OsEventTypeList.FOREGROUND_ENTER_EVENT:
      return { kind: 'foreground_enter' };
    case OsEventTypeList.FOREGROUND_EXIT_EVENT:
      return { kind: 'foreground_exit' };
    case OsEventTypeList.SYSTEM_EXIT_EVENT:
    case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      return { kind: 'system_exit' };
    default:
      return null; // IMU_DATA_REPORT など
  }
}
