# Find Cafe (Even Realities G2)

現在地から付近のカフェを検索して眼鏡にリスト表示し、選んだカフェまで徒歩で案内する Even Hub アプリ。
Vite + TypeScript + `@evenrealities/even_hub_sdk` 0.0.16。

## 使い方 (眼鏡)

| 画面 | 操作 |
| --- | --- |
| カフェ一覧 (起動時) | 起動すると現在地を取得して検索。スワイプで選択、タップで案内開始。長押しメニュー: `Search again` / `Search wider` / `Exit` |
| 案内 (ルート) | 徒歩ルートを取得し、次の曲がり角を表示 (`◀  in 70 m  turn left` / `onto 〇〇通り` / `then ▶ turn right`)。進むべき方向を `◀ ───▲─── ▶` で示し、残り距離・時間も出す。経路から 35 m 以上外れると自動でルートを引き直す |
| 案内 (コンパス) | ルートが取れない時の予備。目的地までの直線距離・方位・向き (`at 2 o'clock`) |
| 案内 (詳細) | 住所・営業時間・ルートの長さ |

案内画面では、タップでルート → コンパス → 詳細の順に切り替わり、ダブルタップで一覧に戻ります。長押しメニューは `Route / Compass / Info` / `Recalculate route` / `Stop navigation` です。目的地まで 20 m 以内に入ると到着と表示します。

スマホ (Even App) 側の画面:

- カフェ一覧: タップすると眼鏡にも案内画面が出る
- 案内中のカフェ: 残り距離、**Google マップ / Apple マップで徒歩ルートを開くリンク**、案内終了ボタン

## ナビゲーションについて (純正ナビとの連携)

Even App の純正 Navigation に目的地を渡す手段は、2026-12 時点の SDK (0.0.16) と Even Hub ドキュメントには**ありません**。
SDK のメソッドもディープリンク / URL スキームも提供されておらず、FAQ でも「システムブラウザでディープリンクを開く方法」は *TBD* となっています。

そのため、このアプリは次のように動きます。

1. **眼鏡上のターンバイターン案内**: 徒歩ルートを [FOSSGIS の公開 OSRM サーバー](https://routing.openstreetmap.de/) (OpenStreetMap ベース、API キー不要) から取得する。スマホの GPS (`startAppLocationUpdates`) で経路上の現在位置を追い、次の曲がり角を案内する。2 回続けて経路から外れたらルートを引き直す (間隔は 15 秒以上空ける)
2. **予備のコンパス案内**: ルートが取れない時は直線距離と方向を出す。ルート取得は 30 秒ごとに再試行する
3. **スマホ側の地図リンク**: Google マップ / Apple マップの徒歩ルート URL。WebView から外部アプリが開くかどうかはドキュメントに書かれていないので、実機で確認が必要

FOSSGIS の OSRM サーバーは個人・少量の利用を想定しています。広く配布する場合は、自前の OSRM / Valhalla サーバーや有料のルート検索サービスを検討してください (`src/route/osrm.ts` を差し替える)。

純正ナビ連携 API が公開されたら、`src/screens/navigate.ts` の案内開始部分をその呼び出しに置き換えればよい構成にしています。

**注意**: iPhone をロックしたり Even アプリを裏に回したりすると WebView が止まり、案内も止まることがあります (Even Hub の制約)。歩いている間は Even アプリを前面に出したままにしてください。

## カフェ検索

OpenStreetMap のデータを、API キーが要らない公開サービスから取得します (Even Hub は .ehpk に API キーを入れることを禁止しているため)。どちらも CORS に対応しています。

| 順 | データ元 | 備考 |
| --- | --- | --- |
| 1 | Nominatim (OSM 公式の検索) | 速く安定。1 回 40 件まで。利用規約に従い 1 秒 1 リクエストに抑えている |
| 2 | Overpass API (予備) | 公開サーバーは混雑で 502 / 504 / 無応答になりやすい。4 つのミラーへ同時に送り、最初に返った結果を使う |

- 半径 300 m → 600 m → 1.2 km → 2.4 km の順に、8 件以上見つかるまで広げる。最大 20 件 (眼鏡のリストの上限)
- データ元やミラーを変えたら `app.json` の network whitelist も合わせて変える
- 表示する地図データには OpenStreetMap のクレジット表記が必要 (スマホ画面に表示済み)

## 開発 (Docker コンテナ)

開発サーバーは Docker Desktop のコンテナで動かします。
Docker Desktop はポート 5180 を Windows ホスト側で公開するため、WSL2 内で直接動かした場合とは違い、同じ LAN のスマホから `http://<Windows の LAN IP>:5180` で届きます。

```bash
docker compose up -d --build     # 開発サーバー起動 (= npm run docker:up)。ソース変更は自動反映
scripts/qr.sh                    # 実機用 QR を表示 (Windows の LAN IP を調べて埋め込む)
docker compose logs -f dev       # ログ
docker compose exec dev npm run typecheck
docker compose exec dev npm test
docker compose exec dev npm run pack   # dist-pack/app.ehpk を作成
docker compose down              # 停止
```

- Vite が表示する `Network: http://192.168.208.x:5180` はコンテナ内部のアドレスで、スマホからは使えません。`scripts/qr.sh` が表示する URL を使ってください
- LAN IP の自動取得に失敗する場合は `LAN_IP=192.168.x.x scripts/qr.sh` で指定します
- スマホから届かない場合は、Windows のネットワークが「プライベート」になっているか、Windows ファイアウォールで Docker Desktop の受信が許可されているかを確認してください
- `package.json` の依存を変えたら `docker compose down -v && docker compose up -d --build` で作り直します (node_modules はコンテナ用の named volume にあり、古いまま残るため)
- シミュレータは GUI なので WSL 側で動かします (`npm install` の後、`npm run sim`)。WSL の `localhost:5180` からコンテナに届きます

- **位置の固定 (シミュレータ / PC 確認用)**: URL に `?mock=緯度,経度` を付けると、その位置を北東へ歩いている扱いになる。
  例: `npx evenhub-simulator "http://localhost:5180/?mock=35.6812,139.7671"`
- Even App の外 (普通のブラウザ) で開くと、ブラウザの位置情報を使ってスマホ側の画面だけで動く

## 構成

```
src/
  main.ts                 エントリ。位置情報の取得元を選び、眼鏡とスマホの画面をつなぐ
  finder.ts               状態管理 (現在地取得 → 検索 → 選択 → 追跡)。眼鏡・スマホ両方が購読
  geo/geo.ts              距離・方位・相対角・表示整形 (純粋関数)
  geo/location.ts         位置情報: Even App / ブラウザ / モック、進行方向の推定
  cafes/search.ts         カフェ検索 (データ元の切替・半径の拡大)
  cafes/nominatim.ts      データ元: Nominatim
  cafes/overpass.ts       データ元: Overpass API (予備)
  cafes/cafe.ts           Cafe 型と共通処理
  route/osrm.ts           徒歩ルートの取得 (OSRM)
  route/route.ts          経路追従: 経路上の現在位置・次の曲がり角・案内文 (純粋関数)
  cafes/format.ts         表示名、バイト数での切り詰め、地図アプリ URL
  screens/cafe-list.ts    眼鏡: カフェ一覧 (ルート画面)
  screens/navigate.ts     眼鏡: 案内画面
  phone/ui.ts             スマホ側の画面
  glasses/                眼鏡 UI ランタイム (画面スタック・レイアウト検証・入力正規化)
test/                     ユニットテスト (Vitest)
app.json                  マニフェスト (location / network 権限)
```

## 実機で確認が必要な点

- **日本語の店名**: 眼鏡のフォントに無い文字は表示されずに消えます (ドキュメントに CJK 対応の記載なし)。
  店名が欠ける場合は `src/cafes/format.ts` の `PREFER_LATIN_ON_GLASSES = true` にすると、`name:en` があるお店は英語名で表示します
- **進行方向**: GPS の heading (歩いている時) か、直近の移動方向から推定するため、立ち止まっている間は方位 (N/NE...) だけを表示します
- **地図リンク**: WebView から Google / Apple マップが開くかどうか
- **バックグラウンド**: WebView が止まると位置の購読も止まるため、フォアグラウンドに戻った時に張り直しています

## 公開 (Even Hub)

`app.json` の `package_id` を自分のものに変えてから (他の人と重ならない逆ドメイン形式。英小文字と数字のみ):

```bash
npx evenhub login                                  # WSL 側で実行 (認証情報は ~/.config/evenhub に保存される)
docker compose exec dev npm run pack
npx evenhub create dist-pack/app.ehpk --name "Find Cafe" --tagline "Find nearby cafes and walk there"   # 初回のみ
```

Even アプリの **Even Hub タブ → Me → Apps → Private builds** からインストールできます (非公開ビルド)。
眼鏡のメニューから起動したい場合はベータ版にします:

```bash
npx evenhub promote 0.1.0 --to beta
npx evenhub testers add <Even アカウントのメールアドレス>   # 届いた招待を承認する
```

更新時は `app.json` の `version` を上げてから `npx evenhub upload dist-pack/app.ehpk -m "変更内容"` → `promote` します。

## ライセンス

[MIT](LICENSE)

地図・店舗データ © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL)。
ルート検索は [FOSSGIS](https://routing.openstreetmap.de/) の OSRM サーバーを利用しています。
