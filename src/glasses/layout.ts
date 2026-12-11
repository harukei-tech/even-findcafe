import {
  ImageContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk';

/** G2 のディスプレイ解像度 (片目)。座標原点は左上。 */
export const DISPLAY_WIDTH = 576;
export const DISPLAY_HEIGHT = 288;

/** 眼鏡画面の制約 (SDK README / シミュレータより) */
export const LIMITS = {
  maxContainers: 12,
  maxText: 8,
  maxImage: 4,
  maxListItems: 20,
  maxListItemBytes: 63,
  maxTextBytes: 999,
  maxMenuItems: 10,
  maxMenuNameBytes: 32,
} as const;

type Rect = { x: number; y: number; width: number; height: number };

type Common = Rect & {
  /** 画面内で一意な名前。textContainerUpgrade / updateImageRawData の宛先になる */
  name: string;
  /** 入力イベントを受け取るか (1画面に1つだけ) */
  capture?: boolean;
  border?: { width: number; color?: number; radius?: number };
  padding?: number;
};

export type TextSpec = Common & {
  type: 'text';
  content: string;
  /** 0〜4 の明るさ (省略時は 4) */
  brightness?: number;
};

export type ListSpec = Common & {
  type: 'list';
  items: string[];
  /** 選択中アイテムに枠を表示する */
  selectBorder?: boolean;
};

export type ImageSpec = Rect & {
  type: 'image';
  name: string;
};

export type ContainerSpec = TextSpec | ListSpec | ImageSpec;

/** 1画面ぶんのレイアウト。Screen.render() が返す。 */
export type PageLayout = {
  containers: ContainerSpec[];
  /** 眼鏡のコンテキストメニュー (長押し等で開く) */
  menu?: { id: number; label: string }[];
};

/** ヘルパー: よく使う全画面テキスト */
export function fullText(name: string, content: string, opts: Partial<TextSpec> = {}): TextSpec {
  return {
    type: 'text',
    name,
    content,
    x: 0,
    y: 0,
    width: DISPLAY_WIDTH,
    height: DISPLAY_HEIGHT,
    padding: 8,
    ...opts,
  };
}

/**
 * PageLayout を SDK のコンテナ定義に変換する。
 * containerID / zOrderIndex は配列順に自動採番する (後ろほど手前に描画)。
 */
export function toPageContainer(layout: PageLayout): {
  page: RebuildPageContainer;
  ids: Map<string, number>;
} {
  const { containers } = layout;
  validate(layout);

  const ids = new Map<string, number>();
  const textObject: TextContainerProperty[] = [];
  const listObject: ListContainerProperty[] = [];
  const imageObject: ImageContainerProperty[] = [];

  containers.forEach((c, i) => {
    const containerID = i + 1;
    ids.set(c.name, containerID);
    const base = {
      xPosition: c.x,
      yPosition: c.y,
      width: c.width,
      height: c.height,
      containerID,
      containerName: c.name,
      zOrderIndex: i + 1,
    };

    if (c.type === 'image') {
      imageObject.push(new ImageContainerProperty(base));
      return;
    }

    const style = {
      isEventCapture: c.capture ? 1 : 0,
      ...(c.border && {
        borderWidth: c.border.width,
        borderColor: c.border.color ?? 15,
        borderRadius: c.border.radius ?? 0,
      }),
      ...(c.padding != null && { paddingLength: c.padding }),
    };

    if (c.type === 'text') {
      textObject.push(
        new TextContainerProperty({
          ...base,
          ...style,
          content: c.content,
          ...(c.brightness != null && { textColor: c.brightness }),
        }),
      );
    } else {
      listObject.push(
        new ListContainerProperty({
          ...base,
          ...style,
          itemContainer: new ListItemContainerProperty({
            itemCount: c.items.length,
            itemName: c.items,
            isItemSelectBorderEn: c.selectBorder === false ? 0 : 1,
          }),
        }),
      );
    }
  });

  const page = new RebuildPageContainer({
    containerTotalNum: containers.length,
    ...(textObject.length > 0 && { textObject }),
    ...(listObject.length > 0 && { listObject }),
    ...(imageObject.length > 0 && { imageObject }),
    ...(layout.menu?.length && {
      menuObject: new MenuContainerProperty({
        menuItems: layout.menu.map((m) => new MenuItemProperty({ itemID: m.id, itemName: m.label })),
      }),
    }),
  });

  return { page, ids };
}

const utf8 = new TextEncoder();
const bytes = (s: string) => utf8.encode(s).length;

/** 実機に送る前に分かるミスはここで弾く (実機では黙って失敗することがあるため) */
function validate({ containers, menu }: PageLayout) {
  const fail = (msg: string) => {
    throw new Error(`[layout] ${msg}`);
  };
  if (containers.length < 1 || containers.length > LIMITS.maxContainers) {
    fail(`containers must be 1..${LIMITS.maxContainers} (got ${containers.length})`);
  }
  if (containers.filter((c) => c.type === 'text').length > LIMITS.maxText) fail('too many text containers');
  if (containers.filter((c) => c.type === 'image').length > LIMITS.maxImage) fail('too many image containers');
  if (containers.filter((c) => c.type !== 'image' && c.capture).length > 1) {
    fail('only one container may have capture: true');
  }
  const names = new Set<string>();
  for (const c of containers) {
    if (names.has(c.name)) fail(`duplicate container name "${c.name}"`);
    names.add(c.name);
    if (c.type === 'text' && bytes(c.content) > LIMITS.maxTextBytes) {
      fail(`text "${c.name}" exceeds ${LIMITS.maxTextBytes} bytes`);
    }
    if (c.type === 'list') {
      if (c.items.length > LIMITS.maxListItems) fail(`list "${c.name}" has more than ${LIMITS.maxListItems} items`);
      for (const item of c.items) {
        if (bytes(item) > LIMITS.maxListItemBytes) fail(`list item "${item}" exceeds ${LIMITS.maxListItemBytes} bytes`);
      }
    }
    if (c.type === 'image' && (c.width < 20 || c.width > 288 || c.height < 20 || c.height > 144)) {
      fail(`image "${c.name}" must be 20..288 x 20..144`);
    }
  }
  if (menu) {
    if (menu.length > LIMITS.maxMenuItems) fail('too many menu items');
    const ids = new Set<number>();
    for (const m of menu) {
      if (m.id === 0 || ids.has(m.id)) fail(`menu id ${m.id} must be non-zero and unique`);
      ids.add(m.id);
      if (bytes(m.label) > LIMITS.maxMenuNameBytes) fail(`menu label "${m.label}" exceeds ${LIMITS.maxMenuNameBytes} bytes`);
    }
  }
}
