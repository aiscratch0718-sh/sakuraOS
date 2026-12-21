# SAKURA OS リビルド 進捗トラッカー

> **更新ルール**: 毎セッション開始時にこのファイルを読む → 作業 → このファイルを更新 → コミット
>
> **必読セット**: `MASTER-PLAN.md`(全体像)+ このファイル(進捗)+ `SESSION-LOG.md`(履歴)

---

## 🎯 現在のステータス

- **進行中フェーズ**: 🎯 **クラフトバンク機能の踏襲(ブランチ `claude/project-resume-331bf9` = `feature/craftbank-parity` + S35、未 push)**
- **完了タスク**: 59 / 約 138
- **最終更新**: 2026-12-06
- **最終セッション ID**: **S86(工場の作業日報の見本を 3 段の流れに: 入力 → 工場長の確認 → 原価管理表 ✅ 保存はまだ)← S85(工場の作業日報の見本の画面 `/sp/factory-report` ✅ 保存はまだ / main に push・Vercel に反映 ✅)← S84(スマホからの差戻しを確認 ✅ / 差戻しの欄の見た目を手直し ✅)← S83(スマホの体験版 14 手順 `tools/demo/build-tutorial-sp.mjs` と、スマホの説明資料 PDF 11 ページ `tools/demo/build-proposal-sp.mjs` ✅ / 現場リーダーが承認・差戻しできない不具合を修正 ✅ migration 0027 本番適用済み)** / **S82(原価管理・工事概況・PC 版 REPORT3入力・スマホのホームを、見本のままデモの案件と同じ名前・数字に ✅ `sample-projects.ts`。実データ化はしていない)** / **S81(提案資料にメニューごとの説明を足した ✅ 22 ページ。未対応: 原価管理・工事概況・PC 版 REPORT3入力・スマホのホームは見本の数字のまま)** / **S80(提案資料の PDF を分かりやすく作り直した ✅ 13 ページ。1 ページ 1 メッセージ・写真は要る所だけ大きく・数字は図に)** / **S79(体験版: 次に押す所を目立たせた ✅ / 見方が写真の外だった手順を直した ✅ 46 手順)** / **S78(作業員の通算・XP・バッジは直さない。クエストは除外中のため取り下げ。復活させるときにまとめて直す)** / **S77(0025・0026 のあと、アプリから日報を出す流れを通しで確認 ✅ 人工実績は 1 回だけ足され、削除で戻る。リセット済み)** / **S76(ログインなし・権限なしで呼べた関数 5 つをふさいだ ✅ migration 0026 本番適用済み)** / **S75(「人工実績」を日報から数え直す形に ✅ migration 0025 本番適用済み・差し戻しが引かれる。未対応: 通算は差し戻しで減らない)** / **S74(デモの案件の「人工実績」を日報から数え直した ✅ 本番適用済み・リセットの SQL にも追加)** / **S73(さくら様向けの提案資料の PDF ✅ 11 ページ。`tools/demo/build-proposal.mjs` → `tools/demo/out/sakura-os-yojitsu-teian.pdf`。金額は未掲載)** / **S72(体験版に 実行予算〜完工の比較 を足した ✅ 46 手順。未対応: 案件の詳細の「人工実績」がデモで予実と合わない / 提案書の PDF)** / **S71(完工した案件のデモデータ ✅ `supabase/demo/demo-completed-project.sql`・本番に投入済み。杜の子保育園で 4 時点の比較が見られる。デモの日報は 40 件に。残り: 体験版・動画に場面を足す)** / **S70(完工の比較 ✅ `/pc/projects/[id]/completion`・migration 0024 本番適用済み・4 時点の比較と最終原価の確定 / 取り消し。残り: 完工した案件のデモデータ / 協力会社の台帳 / 見積の外注費・工種 / 請求書 OCR)** / **S69(追加工事・仕様変更の台帳 ✅ `/pc/projects/[id]/changes`・migration 0023 本番適用済み・合意済みの追加請求を予実の売上に足す。残り: 協力会社の台帳 / 完工の比較 / 見積の外注費・工種 / 請求書 OCR)** / **S68(施工中の予実 ✅ `/pc/projects/[id]/actuals`・migration 0022 本番適用済み・デモ用の仕入 8 件。残り: 追加工事・協力会社の台帳 / 完工の比較 / 見積の外注費・工種 / 請求書 OCR)** / **S67(予実原価管理の要望を受領 → 実行予算 ✅ `/pc/projects/[id]/budget`・migration 0021 本番適用済み。「原価管理の実データ化は中止」は取り消し。残り: 見積の外注費・工種 / 施工中の予実・見込み / 追加工事・協力会社の台帳 / 完工の比較 / 請求書 OCR)** / **S66(体験版を詳しく: 画面の見方・37 手順 / 社内用の見積書をやめた)** / **S65(動画・体験版で時給の注意とテスト用データを隠す / ログインする事務の人を秋元さんに)** / **S64(体験版 = チュートリアル兼デモプレイ ✅ 28 手順。`tools/demo/build-tutorial.mjs`)** / **S63(デモ動画を録画 ✅ 2分33秒。`tools/demo/record-demo.mjs`)** / S62 デモデータ・自社情報・メンバー取込 / S61 契約書 / **S60(見積書の画面・印鑑・PDF を実データで確認 ✅ / PDF の住所と印鑑の重なりを修正)**。S59 マスタ管理のアイコン / S58 見積書 + 自社情報 / S56(見積作成。デモの第 2 段階。0018 本番適用済み・実データで確認 ✅ / PDF が作れなかった不具合を修正)**。S55 原価表の取り込み / S54 案件の保存を実データで確認 ✅ / 空の金額が 0 円になる不具合を修正 / S53 案件に責任者・現場住所・見積期限・想定人工・ステータス「見積」を追加(0016 本番適用済み)/ S52 案件一覧を実データに / S51 試しのデータでダッシュボード・通知を確認 ✅ / クエスト・車両工具・配置マップを除外 / S50 通知を実データに / S49 ダッシュボードを実データに / S48 色ラベル本番適用 ✅ / S47 色ラベル / S46 4 点の修正 / S45 実データでの保存確認 ✅ / S44 標準書体 / S43 競合を作れないように / S42 期間での作成 / S41 色分け・詳細表示 / S40 3 タブ構成
- **除外中の機能(2026-11-29 畠中様)**: クエスト・バッジ・ポイント / 車両・工具(運転日報を含む)/ 配置マップ。`src/lib/feature-flags.ts` を true に戻せば復活。あとで追加するかもしれない
- **要対応(データ)**: 現場リーダー・作業員の時給が未設定。設定しないと人件費が 0 円で計算される(ホームに案内を表示)
- **⚠ 進め方の決まり(畠中様の指摘 2026-11-28)**: 踏襲する機能は、作る前に必ずクラフトバンクの実画面を Chrome で確認する。記録は CRAFTBANK-PARITY.md 末尾
- **決定(2026-11-28)**: 同じ人を、時間帯の重なる 2 現場には配置できない(時間帯が別なら可)。以前の「警告のみ」から変更
- **実データ確認(2026-11-29)**: 期間作成 / 二重作成の防止 / 割り当て / 解除 / カレンダー / 削除 は本番 DB で確認済み。「移す」と競合の拒否は未確認(案件が 1 件のため)
- **🔴 本番リリース前に必須**: Vercel の環境変数に `QUICK_LOGIN=off` を設定(テスト用クイックログインとパスワード表示を止める)。未設定の今は誰でも入れる
- **⚠ 見本データが残っている画面**(S49 で判明。通知は S50 で実データ化済み): 原価管理 / 見積作成・請求書発行(new)/ 工事概況 / スマホのホーム(案件管理は S52 で実データ化済み。クエスト・バッジ / 車両・工具 / 配置マップ は除外中)。ダッシュボードは実データになったが、リンク先が見本のまま。順に実データへ
- **★ お客様の要望のデモ(見積〜入金。2026-11-29 受領)**: 「原価」= 見積の前の仕入単価。6 段階(①原価表取込 ✅ S55 ②見積作成 ✅ S56 ③見積書 ✅ S58・S60 実データで確認 ④契約書 ✅ S61(0020 本番適用済み・実データで確認)⑤追客管理 ⑥工事・入金)。**最優先はデモ動画**(2026-12-06〜。docs/demo/DEMO-PLAN.md。本番にデモデータ・自社情報・クラフトバンクのメンバー 76 人を入れた。S63 で録画の台本を作り、第 3 版を撮った。撮るたびに `supabase/demo/demo-reset-after-recording.sql` で戻す。**本番の撮影は基準日 12/7(月)に合わせて平日に撮る**)。⑤追客管理はその後。契約書の条文はサンプル(雛形待ち)。**正しい自社情報の入力が必要**。人工の単価は仮の値(秋元様のデータ待ち)。詳細は SESSION-LOG の S55。原価管理(実績の集計)の実データ化は中止
- **⏸ 次にやること**: (0015 は 2026-11-29 に本番へ適用済み・実データで確認済み)①**push**(畠中様)。**本番 DB は 0015 適用済みだが、本番の画面コードはまだ古い**。古いコードは新しい列を使わないので動作に影響はない ②「移す」と競合の拒否の実データ確認(案件が 2 件必要)③push(畠中様)④次のクラフトバンク機能(確定・仮予定 / 期間のまとめて変更・削除 など。着手前に実画面を確認) ⑤見本データが残っている画面を実データへ(通知・案件一覧は済み。次の候補: 原価管理)⑥(案件の保存・ステータス変更は S54 で確認済み)⑦案件の残り: 協力会社(台帳が要る)/ 出来高(入力場所を決める)/ コピー・CSV・フォルダ・報告タブ・案件内のカレンダー。**本番 DB は 0016 も適用済み・画面コードは未 push**(通知・ダッシュボードの「データがある状態」は S51 で確認済み)
- **デザインの固定基準**: リポジトリ直下 `DESIGN.md`(全ページが従う。旧 design-system-tokens.md は不採用)
- **✅ 手配表のデザイン確定**: 2026-11-28 畠中様が v3 の **A 配置盤** を選択。S35 で `/pc/schedules` の初期表示として本制作済み(週間表・人別の表は表示切替で残す)。見本は `design/proposals/2026-11-28_schedule-3options-v3.html`
- **踏襲状況の一覧**: `docs/rebuild/CRAFTBANK-PARITY.md`
- **0014_schedules**: **本番 Supabase(SakuraOS)に適用済み**。2026-11-28 に migration 一覧で確認(version `20261128081326`、`schedule_entries` / `schedule_assignments` あり、RLS 有効)。そのため本番の /pc/schedules は見本データではなく実データ(live モード)で動く
- **未 push**: ブランチ `claude/project-resume-331bf9`(作業ツリー `.claude/worktrees/project-resume-331bf9`)。push は畠中様が実行予定
- **次セッションでやること**:
  1. ログインした状態で配置盤の保存動作(入れる / 外す / 移す / 残す)を実データで確認(0014 は適用済みを確認済み)
  2. 配置盤の残り: マウスでのドラッグ操作・キーボード操作の実機確認、辛口検証の再採点(DESIGN.md §11)
  3. 次のクラフトバンク機能(日報の項目拡張 / 案件の出来高・人工予実)
- **最新デプロイ**: `e5facda`(本番疎通確認済 `{ok:true, elapsedMs:62}`)
- **公開 URL**: `https://sakura-os-bice.vercel.app`(Vercel Auth 撤廃済み、外部 share 可)
- **Cron 稼働状況**: 毎週月曜 09:00 JST に `/api/keepalive` 自動実行(次回 2026-06-29 月 09:00)
- **進捗保存ルール**(畠中様確定 2026-05-12):
  - **各タスク完了後**:必ず PROGRESS.md / SESSION-LOG.md を更新してコミット
  - **各タスク着手前**:必ず PROGRESS.md / SESSION-LOG.md を読み込む
  - **各タスク着手前**:ベストプラクティスを事前宣言してから実装着手

### ✅ Phase 12 完了済(ダッシュボード関連 = 1 画面で約 40 コミット)

**S6.6-S6.8(修正セット A/B/C)**: ダッシュボード参照画像準拠化 / 配管業テキスト維持
- 1 画面 fit(中段+下段統合 12 カラム grid)
- KPI カード仕上げ(数値・色・余白)
- 承認待ちカラム拡張 / 配置マップ 5 色ピン / クエストバッジ拡充

**S7 ライトテーマ + コーポレート tone 全面書換え**: 3 specialist 並列
- サイドバー濃紺 → 白ベース、ゲーミフィケーション要素圧縮
- KPI カード left 4px 縦アクセントバー
- 状態 pill パステル化

**S8 配管業 mock + 開発者メニュー条件表示 + 経過時間表記**

**S9 counter-scaling 撤廃**(Codex の 150% 対策を巻き戻し)
- globals.css の `@media` 200 行(`!important` 30+)削除
- 1280×720 CSS pixel を native 基準に再構築
- `transform: scale(0.56)` 廃止でフォント・線シャープに

**S10 viewport 585px 完全 fit + content 密度最適化**(約 20 コミットの試行錯誤)
- 実 viewport が 585px(1280×720 - browser chrome 135px)であることを JS で発見
- 段別 panel 高さ: 中段 180 / 下段 260
- col-span 上段 3/5/4(今日のやること narrow、承認待ち wide、配置マップ medium)
- 下段 4/4/4 等幅
- 売上原価利益(右下)200px、配置マップ(右上)240px(余白を上に移動)

**S11 各 panel 内 content 最適化**
- 承認待ち / 現場別進捗: 7 列 table → card レイアウトと 5 列 table の折衷
- クエスト・バッジ: 2 段構成(XP+Quest 上、Badges 下フル幅)
- 売上原価利益チャート: SVG 月ラベル / Y軸ラベル切れ修正(fontSize 14 + PAD.l 62)

**S12 配置マップ Google Maps iframe 化 + 宮城県統一**
- 配置マップ:自社 SVG → `<iframe src="https://maps.google.com/maps?q=38.27,140.95&z=9...">`
  (API キー不要、後で JS API + 5 色ピンに切替予定 P12-01-map)
- mock データを宮城県の配管現場 5 件に統一(仙台駅前 / 泉中央 / 石巻 / 多賀城 / 名取)
  + lat/lng 座標を保持(将来 JS API 移行用)
- ダッシュボードの 承認待ち / 現場別進捗 も同じ宮城県名に統一

**S12 REPORT3 入力 PC 版新規作成**
- `/pc/report3/new/page.tsx` + `Report3InputForm.tsx`(663 行)
- 5 ステップ Stepper + 2 カラム layout(form 9 / 右 widget 3)
- 基本情報 + 作業内容 + 時刻 + 安全/天候/メモ + 写真添付
- 右サイドバー: 本日の配属現場 card + Tips + 反映先 chips(日報/原価/工事概況/XP)
- アクションバー: 戻る / 一時保存 / 下書き保存 / 送信して反映
- 宮城県配管業向け mock データ(WORK_CATEGORIES、PROJECTS)
- サイドバー nav の「REPORT3入力」を /sp/ → /pc/ に変更

### ✅ S13 で完了済(案件管理画面)

**P12-02 案件管理画面**(commit `51aec65`、3 ファイル、998 行)
- `src/app/(authenticated)/pc/projects/_data/mock-projects.ts`(15 件 mock)
- `src/app/(authenticated)/pc/projects/page.tsx`(Server Component)
- `src/app/(authenticated)/pc/projects/ProjectsListClient.tsx`(2-pane Client)
- 構成:KPI 4 cards + Filter bar + 左 list 8 列 table + 右 detail panel
- 宮城県 15 件 mock(既存 5 件 + 追加 10 件)、lat/lng 含むので将来 Google Maps JS API 連携可
- ステータス pill 4 色(進行中/遅延/完了予定/完了済)、sortable / filterable

### ✅ S14 で完了済(通知画面)

**P12-03 通知画面**(commit `5a3fffa`、3 ファイル、864 行)
- `src/app/(authenticated)/pc/notifications/_data/mock-notifications.ts`(18 件 mock)
- `src/app/(authenticated)/pc/notifications/page.tsx`(Server Component)
- `src/app/(authenticated)/pc/notifications/NotificationsClient.tsx`(2-pane Client)
- 構成:KPI 4 cards(未読/緊急/要対応/既読)+ Filter(検索 + カテゴリ + 優先度 + 状態)
  + 左 list(カテゴリアイコン + タイトル + 詳細 + 関連 + pill + 経過)+ 右 detail panel
- 18 件 mock(配管業 + 宮城県現場向け):
  - カテゴリ 6 種(report3 / approval / qualification / incident / project / system)
  - 優先度 3 段階(urgent / warn / info)
  - 状態 2 種(unread 12 件 / read 6 件)
- 未読 12 件 = サイドバー badge / ダッシュボード 🔔12 と一致
- 案件管理と同じ 2-pane パターン踏襲、コード資産再利用

### ✅ S15 で完了済(配置マップフルページ版)

**P12-04 配置マップ**(commit `44a016d`、2 ファイル、+863 行)
- `src/app/(authenticated)/pc/dispatch-map/page.tsx`(Server Component)
  - ComingSoonPage を実画面に置換
- `src/app/(authenticated)/pc/dispatch-map/DispatchMapClient.tsx`(3-pane Client)
- 構成:3-pane layout(grid 12 col, 3 / 6 / 3)
  - 左 panel(フィルター): 検索 + 日付 + エリア(自動抽出) + 工種 + 状態 checkbox + 稼働状況
  - 中央 panel(マップ): 表示モード切替 + 検索 + Google Maps iframe + 凡例 + ピン chips
  - 右 panel(詳細): Header + 配置作業員 + 案件情報 + 進捗バー + クイックアクション
- MOCK_PROJECTS(15 件、lat/lng 含む)を pc/projects から直接 import 再利用(DRY)
- STATUS_META(4 色)も共有
- 選択案件があれば lat/lng + z=14、無ければ宮城県中心 z=9 で iframe URL を切替
- 状態 pill 4 色多重表現(色 + ドット + テキスト)
- 配置作業員アバター(イニシャル円形 + 役割 + リーダー badge)

### ✅ S23 で完了済(モバイル /sp/home = Phase 12 完了)

**P12-11 モバイル版 /sp/home 最適化**(commit `43dcb53`、2 ファイル、+556 行)
- `src/app/(authenticated)/sp/home/page.tsx`(Server、mock-driven 化)
- `src/app/(authenticated)/sp/home/SpHomeClient.tsx`(縦長ハブ Client)
- 構成:
  - ヘッダー(アバター + 通知 bell + 未読 3 件 badge)
  - 本日の現場 card(進捗バー + メタ 4 項目、tel: link)
  - 大型 3 ボタン(出勤/退勤/REPORT3、min-h 88px、タッチ最適化)
  - 今日のタスク(4 件チェックリスト、aria-pressed)
  - REPORT3 クイック入力(時刻 input + 詳細入力 CTA)
  - 本日の進捗統計(3 stats)
  - ゲーミフィケーション(Lv. 12 + XP + バッジ 3)
  - チームクエスト(72%)
  - お知らせ(3 件プレビュー、緊急 rose)
- タッチ最適化:全インタラクティブ要素 min-h-[44px](WCAG 2.5.5)
- JS budget: 6.79 kB / First Load JS 112 kB(SP 予算内余裕)

### 🎉 Phase 12 完了サマリー(11 画面 / 23 セッション)
| ID | 画面 | 行数 | セッション |
|---|---|---|---|
| P12-01 | ダッシュボード(/pc/home)| (S6.5-S12 統合) | 反復改善 |
| P12-02 | 案件管理 | +998 | S13 |
| P12-03 | 通知 | +864 | S14 |
| P12-04 | 配置マップ + Leaflet 化 | +863 + 267 | S15 + S17 |
| P12-05 | スケジュール | +762 | S16 |
| P12-06 | 見積書作成 | +862 | S18 |
| P12-07 | 請求書発行 | +1,164 | S19 |
| P12-08 | 原価管理 | +660 | S20 |
| P12-09 | クエスト・バッジ | +859 | S21 |
| P12-10 | 車両・工具 | +836 | S22 |
| P12-11 | SP ホーム最適化 | +556 | S23 |
| **合計** | **11 画面** | **+9,691 行** | **15 機能セッション** |

### ✅ S22 で完了済(車両・工具統合管理画面)

**P12-10 車両・工具**(commit `8108e2c`、2 ファイル、+836 行)
- `src/app/(authenticated)/pc/fleet/page.tsx`(Server、ロール gated)
- `src/app/(authenticated)/pc/fleet/FleetClient.tsx`(KPI + Tabs + 2-pane)
- 構成:KPI 4 + タブ 3 + フィルタバー + 左 list table + 右 detail panel
- 右 detail: ヘッダー + 配属案件 + 警告 + 工程予定 + 整備履歴 + GPS ミニマップ
- GPS ミニマップは配置マップの `MapView`(Leaflet)を再利用(DRY、無料)
- 9 件 mock(車両 6 + 工具 3、SAKURA 配管業向け)
- 4 ステータス(active/maintenance/idle/warning)+ 色 + アイコン多重表現
- 既存 /pc/vehicles, /pc/tools は温存、/pc/fleet を統合 dashboard 化

### ✅ S21 で完了済(クエスト・バッジ フルページ = Phase 4 開始)

**P12-09 クエスト・バッジ**(commit `5d56ce1`、2 ファイル、+859 行)
- `src/app/(authenticated)/pc/gamification/page.tsx`(Server、mock-driven 化)
- `src/app/(authenticated)/pc/gamification/GamificationClient.tsx`(KPI + Tabs + Cards)
- 構成:
  - KPI 4 cards(Lv. 18 / 累計 128,450 XP / クエスト達成率 / バッジ 8/12)
  - Featured Quest 大カード(今月のチャレンジ、85% 進捗、+5000 XP)
  - タブ 3(個人クエスト 4件 / チームクエスト 3件 / バッジ 12種)
  - 右サイドバー:プロフィール + 最近獲得 + おすすめ + 今後の予定
- 4 段 rarity(COMMON/RARE/EPIC/LEGENDARY)+ 色 + アイコン + ラベル
- 既存 Supabase 連携(profiles + gamification_events 等)は全面置換

### ✅ S20 で完了済(原価管理画面 = Phase 3 完了)

**P12-08 原価管理**(commit `a5803c2`、2 ファイル、+660 行)
- `src/app/(authenticated)/pc/cost/page.tsx`(Server、ロール gated + mock 渡し)
- `src/app/(authenticated)/pc/cost/CostManagementClient.tsx`(KPI + Chart + Table + Ranking)
- 構成:
  - KPI 4 cards(売上累計 / 利益率 + Donut SVG / 原価合計 / 利益額)
  - 中央 9 col: 月次 売上・原価・利益 SVG bar chart + 案件別 table(6 列)
  - 右 3 col: 利益率 Top 5 / 低利益案件警告 / 工種別 利益率 凡例
- 純粋関数 `deriveCostMetrics(project)` 切り出し
  - 売上 = contractYen × progressPct / 原価 = 売上 × 工種別原価率
- 工種別原価率テーブル(6 種):配管点検 45% (最高利益) 〜 改修 70% (最低利益)
- ロール gate: office/ceo/system のみ(売上情報は経営層限定)

### ✅ S19 で完了済(請求書発行画面)

**P12-07 請求書発行**(commit `c634657`、2 ファイル、+1,164 行)
- `src/app/(authenticated)/pc/invoices/new/page.tsx`(mock-driven Server)
- `src/app/(authenticated)/pc/invoices/new/InvoiceBuilderClient.tsx`(2-pane Client)
- 構成:タブ 4(請求情報/明細/プレビュー/入金管理)+ KPI 4 + 2-pane + 入金ステータスバー
- 見積書と差別化:
  - 請求書 No. INV-2026-XXX
  - ステータス 5 種(draft/sent/partial/paid/overdue)+ 自動推論
  - 入金履歴(amount + date + method + note + 削除)
  - 入金率プログレスバー + 4 段進行表示
  - 純粋関数 calculatePaymentSummary() 切り出し
- 既存 InvoiceForm.tsx (308 行 Supabase) は保持

### ✅ S18 で完了済(見積書作成画面 = Phase 3 開始)

**P12-06 見積書作成**(commit `d6cfe88`、3 ファイル、+862 行)
- `src/app/(authenticated)/pc/estimates/new/page.tsx`(Server、ロール gated + mock 渡し)
- `src/app/(authenticated)/pc/estimates/new/EstimateBuilderClient.tsx`(2-pane Client、804 行)
- `src/app/globals.css`(.form-input ユーティリティクラス追加)
- 構成:
  - タブ 4 枚(基本情報 / 明細 / プレビュー / 承認フロー、aria-selected)
  - KPI 4 cards(進行中 / 受注済み / 失注 / 売上)
  - 左 panel(7 col):基本情報フォーム + 見積明細 table(inline 編集可)+ 合計表示
  - 右 panel(5 col、sticky):御見積書プレビュー(リアルタイム反映)
  - 下端アクションバー(戻る/下書き保存/PDF/印刷/クラウドサイン/承認申請)
- 工種別単価テーブル(6 種)+ 工種別明細テンプレート(案件選択で自動投入)
- 既存 EstimateForm.tsx (304 行、Supabase 連携)は保持(将来本実装で活用)
- TODO 明記:P12-06-data(DB 連携)/ P12-06-decimal(decimal.js 移行)

### 🕓 保留タスク(畠中様確認済 / 後回し)

**P12-XX-google-maps-api 配置マップを Google Maps JS API に切替**
- 状態:**法人カード到着待ち**(2026-05-14 畠中様確定)
- 着手条件:
  1. 畠中様が法人カードを受領
  2. Google Cloud Console で API キー発行(15-20 分)
  3. Vercel 環境変数 `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` に登録
- 実装範囲:
  - `npm install @vis.gl/react-google-maps`
  - `MapView.tsx` 内部のみ書換(`MapContainer` → `<APIProvider><Map>`、
    `TileLayer` 削除、`Marker` → `AdvancedMarkerElement`、`Popup` → `InfoWindow`)
  - 呼び出し側(`DispatchMapClient.tsx`)は無変更
- 工数:1-2 時間
- コスト試算:社員 50 名 × 3 回/日 × 20 営業日 = 3,000 Map Loads/月
  → 無料枠 28,500 Loads/月 の約 10%、月額 ¥0 で運用可能

### ✅ S17 で完了済(配置マップ Leaflet 化)

**P12-04-map Leaflet+OpenStreetMap 化**(commit `44dc165`、5 ファイル、+267 行)
- 背景: 畠中様要望「宮城県全体ビューで複数ピン同時表示」
- Google Maps iframe(`q=lat,lng` パラメータ仕様により 1 ピン制約)→ Leaflet に置換
- 新規 `_components/MapView.tsx`(抽象コンポーネント、108 行)
  - react-leaflet 5 + leaflet 1.9 + OpenStreetMap タイル
  - 4 色 SVG しずく型ピン(active=青/delayed=赤/upcoming=橙/completed=緑)
  - 選択時 1.3 倍ズーム + 強い影
  - Popup(案件名 / 工種 / 状態 / 住所 / リーダー / 進捗)
  - RecenterOnSelect: 選択変更でスムーズパン
- DispatchMapClient.tsx:
  - `next/dynamic({ ssr: false })` で MapView を client-only ロード
  - 初期: MIYAGI_CENTER (38.45, 141.0) + zoom 8 で宮城県全域
  - PIN_COLOR_BY_STATUS は MapView から import(DRY)
- globals.css: `leaflet/dist/leaflet.css` import 追加
- コスト: ¥0(BSD-2 / MIT / ODbL、API キー不要、商用利用可)
- 将来 Google Maps JS API 移行: MapView.tsx 内部のみ書換でよい設計

### ✅ S16 で完了済(スケジュール画面)

**P12-05 スケジュール**(commit `0ca20f8`、2 ファイル、+762 行)
- `src/app/(authenticated)/pc/schedules/page.tsx`(Server Component、ComingSoonPage 置換)
- `src/app/(authenticated)/pc/schedules/SchedulesClient.tsx`(3-pane Client)
- 構成:3-pane layout + 週ナビゲーター
  - 左 panel(2 col): 検索 + 工種 + 状態 + 工種凡例 + チームコスト mini stats
  - 中央 panel(7 col): 案件 × 週ビュー(8 列 table = 案件 + 7 日)
    - thead に日付 + 曜日、本日青ハイライト、週末グレー
    - セル: 工種色 chip + subType + 日付 + 人数(aria-label 付き)
    - 工期外セルは空、土日は配置なし
  - 右 panel(3 col): 当日 KPI 3 + 案件リスト + 未配置者 3 + 印刷 + 配置マップへ
- MOCK_PROJECTS から週内に工期重なる案件のみ filter
- generateMockAssignment(project, date): 工種別 subType pool + 決定的人数生成

### 🎯 次セッション着手内容(畠中様確定の効率順)

**Phase 2 完了 → Phase 3(金額系)に移行**

**P12-06 見積書画面**(NEXT) ← **次に着手**
- 参照画像: `参照データ/見積書.png`
- Stepper 再利用(REPORT3 入力で使用済)
- MOCK_PROJECTS 連携で見積行生成

**Phase 2(単独実装可能・demo 価値高)**
- P12-03 通知画面(list + filter、シンプル、サイドバー 🔔12 と連動)
- P12-04 配置マップフルページ版(既存 DispatchMapPreview を拡張)
- P12-05 スケジュール画面(案件 × カレンダー)

**Phase 3(金額系)**
- P12-06 見積書画面(Stepper 再利用)
- P12-07 請求書画面(見積書から派生)
- P12-08 原価管理(KpiCard / Chart 再利用)

**Phase 4(Polish)**
- P12-09 クエスト・バッジフルページ版
- P12-10 車両・工具
- P12-11 モバイル版 /sp/* 最適化

### 📑 関連監査レポート(必読)
- `docs/rebuild/audit-reports/2026-05-11_S5_reference-data-audit.md`(参照画像 12 枚分析)
- `docs/rebuild/audit-reports/2026-05-11_S6.5_dashboard-comparison.md`

---

## 📋 タスク進捗一覧

凡例: ⬜ 未着手 / 🔄 進行中 / ✅ 完了 / ⏭️ スキップ(理由要記載)

### Phase 1: ビジュアル基盤

- ✅ **P1-01** Tailwind config にデザイントークン追加
- ✅ **P1-02** グローバル CSS 変数の整備
- ✅ **P1-03** `<KpiCard>` コンポーネント
- ✅ **P1-04** `<AlertCard>` `<AlertItem>` コンポーネント
- ✅ **P1-05** `<ProgressBar>` `<HpBar>` コンポーネント
- ✅ **P1-06** `<DataTable>` `<DataTableBasic>` + `.data-table` クラス
- ✅ **P1-07** `<Tag>` コンポーネント + pill-p1〜p4 / pill-gold/silver/bronze
- 🔄 **P1-08** 既存ページの段階的差し替え(P2-01 と並行で実施)

### Phase 2: ダッシュボード再構成 + ししまる

- ✅ **P2-01** ダッシュボードレイアウト刷新
- ✅ **P2-02** KPI クエリ実装
- ✅ **P2-03** アラート集約クエリ
- ✅ **P2-04** 本日の稼働現場テーブル
- ✅ **P2-05** タイムライン(audit_log ベース)
- ✅ **P2-06** 🦁 ししまるサジェスト(ルールベース)
- ✅ **P2-07** 🦁 ししまるの表情ロジック(5 mood)
- ⬜ **P2-08** 通知ドロップダウン(P4 で実施予定 — 後回し)
- ⬜ **P2-09** 既存ランキングページ位置づけ整理(P3-A 着手時に判断)

### Phase 3-A: ポイント管理

- ✅ **P3-A-01** マイグレーション 0012(全 5 テーブル + award_points 関数 + RLS)
- ✅ **P3-A-02** シード(point_rules 6件 + rewards 6件)
- ✅ **P3-A-03** Server Actions(award/request/approve/reject/fulfill/optOut)
- ⏭️ **P3-A-04** 自動付与バッチ(pg_cron)→ Phase 4 へ延期
- ✅ **P3-A-05** `/pc/points` ページ
- ✅ **P3-A-06** `/pc/points/rules` ページ
- ✅ **P3-A-07** `/pc/points/exchange-requests` ページ

### Phase 3-B: パワプロ風ステータス

- ✅ **P3-B-01** マイグレーション 0013(orm-specialist 起動)
- ✅ **P3-B-02** シード(称号 12 件 + 特殊能力 8 件)
- ⏭️ **P3-B-03** スキルパラメータ算出ロジック → 後回し(placeholder で動作確認可)
- ✅ **P3-B-04** `/pc/profile/status` ページ
- ✅ **P3-B-05** SVG レーダーチャート(react-specialist 起動)
- ✅ **P3-B-06** 称号付与モーダル(interaction-designer 起動)
- ✅ **P3-B-07** 称号獲得演出オーバーレイ(css-animation-specialist 起動)
- ⬜ **P3-B-08** 全社員一覧ページ強化 → S5 に持ち越し

### ~~Phase 3-C: 現場マップ(マリオ風)~~ — **廃止(2026-05-11、畠中様判断)**

参照画像に存在しないため廃止。配車マップは Phase 12-04(実地理 Google Maps)で代替。

- ⏭️ ~~P3-C-01〜08~~ 廃止

### ~~Phase 3-D: ボスHPモニター~~ — **廃止(2026-05-11、畠中様判断)**

参照画像に存在しないため廃止。

- ⏭️ ~~P3-D-01〜04~~ 廃止

### Phase 3-E: 幹部育成

- ⬜ **P3-E-01** マイグレーション 0015
- ⬜ **P3-E-02** `/pc/training` 一覧
- ⬜ **P3-E-03** スキルツリー画面

### Phase 4: 演出仕上げ

- ⬜ **P4-01** 数値カウントアップアニメ
- ⬜ **P4-02** entry アニメ
- ⬜ **P4-03** ししまる float アニメ
- ⬜ **P4-04** モバイル版主要画面

### Phase 5: CORE 業務補完(TASK / SCH / ATT 専用打刻)

- ⬜ **P5-01** マイグレーション 0014(tasks / schedules / attendance_punches)
- ⬜ **P5-02** REPORT3 fanout に tasks.actual_hours 加算を追加
- ⬜ **P5-03** `/pc/projects/[id]/tasks` Kanban ボード
- ⬜ **P5-04** `/sp/tasks` モバイル: 自分のタスク一覧
- ⬜ **P5-05** `/pc/schedules` 配車表(週間ビュー)
- ⬜ **P5-06** `/pc/schedules/edit` スケジュール編集
- ⬜ **P5-07** `/sp/today` 今日の予定 + タスク
- ⬜ **P5-08** ATT 打刻 server action(GPS 取得)
- ⬜ **P5-09** `/pc/attendance` 勤怠一覧(管理者)
- ⬜ **P5-10** スケジュール → REPORT3 の予選定
- ⬜ **P5-11** タスク差戻し / 連動の通知
- ⬜ **P5-12** TASK / SCH / ATT のロール別画面ガード

### Phase 6: GENKA 詳細 + GAIKYO

- ⬜ **P6-01** マイグレーション 0015(project_cost_breakdown view + construction_overview)
- ⬜ **P6-02** 集計再計算関数 recalculate_construction_overview
- ⬜ **P6-03** `/pc/projects/[id]/cost` 現場別 原価管理表
- ⬜ **P6-04** `/pc/gaikyo` 工事概況表(全社)
- ⬜ **P6-05** `/pc/gaikyo/[projectId]` 現場別工事概況詳細
- ⬜ **P6-06** `/pc/customer-sales` 既存ページ強化
- ⬜ **P6-07** REPORT3 / supplier_invoice / vehicle_run / invoice の overview 再計算 trigger
- ⬜ **P6-08** PDF 出力 — 工事概況表

### Phase 7: 外部 SaaS 連携

- ⬜ **P7-01** 環境変数 + `/pc/settings/integrations` 接続状態
- ⬜ **P7-02** LINE WORKS — 通知送信モジュール
- ⬜ **P7-03** LINE WORKS — グループマッピングテーブル + UI
- ⬜ **P7-04** LINE WORKS — 通知ルーティング server action
- ⬜ **P7-05** LINE WORKS — 異常検知 + 入力遅れ通知バッチ
- ⬜ **P7-06** Money Forward — OAuth2 認証フロー
- ⬜ **P7-07** Money Forward — 仕訳 CSV 生成 + 連携
- ⬜ **P7-08** Money Forward — 給与連携
- ⬜ **P7-09** Money Forward — 連携ログ + 再送機能
- ⬜ **P7-10** Cloud Sign — 契約書送信 server action
- ⬜ **P7-11** Cloud Sign — 締結ステータス webhook 受信
- ⬜ **P7-12** Cloud Sign — 締結済み PDF を Storage に保存
- ⬜ **P7-13** Google Maps — 案件住所からマップ表示
- ⬜ **P7-14** Google Maps — 配車ルート表示
- ⬜ **P7-15** Google Maps — 現場マップ実地理マップ統合(P3-C と統合)
- ⬜ **P7-16** 連携テスト + フェイルセーフ

### Phase 8: ゲーミフィケーション完成 + AI 統合

- ⬜ **P8-01** バッジ画面 `/pc/badges` `/sp/badges`(図鑑形式)
- ⬜ **P8-02** クエスト画面 `/pc/quests` `/sp/quests`
- ⬜ **P8-03** クエスト達成判定バッチ
- ⬜ **P8-04** XP 自動付与拡張(称号/連続出勤/KY/バッジ)
- ⬜ **P8-05** ランクアップ通知 + 演出
- ⬜ **P8-06** 称号自動付与ロジック evaluate_titles_for_user
- ⬜ **P8-07** さくらししまる AI ナビ — 状況察知エンジン
- ⬜ **P8-08** `<SakuraShishimaruNavi>` 全画面右下フローティング
- 📐 **P8-09** Claude API ハイブリッド統合(ADR-0002 で設計確定済、実装は最後)
  - ⬜ P8-09a PII 匿名化レイヤー(`src/lib/ai/sanitize.ts`)
  - ⬜ P8-09b Claude API クライアント + system prompt 整備
  - ⬜ P8-09c フォールバック構造 + 監査ログ(migration 0017)
  - ⬜ P8-09d コーチング機能(ステータス画面)
  - ⬜ P8-09e 自由質問機能(`/pc/ai-assistant`、office+ のみ)
  - ⬜ P8-09f 月次レポート所感(月次バッチ)
  - ⬜ P8-09g AI 利用ダッシュボード(`/pc/admin/ai-usage`)
  - ⏸️ P8-09h **クライアント説明資料の再提示(P8-09a 着手直前マイルストーン)**

### Phase 9: ロール別画面ガード徹底

- ⬜ **P9-01** ガード対象の網羅監査
- ⬜ **P9-02** 中央ガード関数 requireRole(allowed) 実装
- ⬜ **P9-03** 全マスタ画面に requireRole 適用
- ⬜ **P9-04** Sidebar / `<RoleGate>` で UI レベル隠蔽
- ⬜ **P9-05** ロール別 Playwright テスト

### Phase 10: 汎用ファイル管理(Google Drive 風) + ロール別アクセス制御 + バックアップ + 履歴

- ⬜ **P10-01** マイグレーション 0016(file_folders / files / file_access_grants / file_access_log)
- ⬜ **P10-02** can_access_file() アクセス可否判定関数
- ⬜ **P10-03** Storage バケット `files` + RLS ポリシー
- ⬜ **P10-04** `/pc/files` ルートエクスプローラ
- ⬜ **P10-05** `/pc/files/[folderId]` フォルダ詳細
- ⬜ **P10-06** `<FileUploadDialog>` ドラッグ&ドロップ
- ⬜ **P10-07** `<FolderTree>` 仮想スクロール
- ⬜ **P10-08** `<FilePreview>` 画像/PDF/Office
- ⬜ **P10-09** `<FileAccessControlDialog>` 権限管理 UI
- ⬜ **P10-10** 既存 safety_documents / contractor_templates / receipts.photo_url の段階的統合
- ⬜ **P10-11** 履歴管理 + バージョニング
- ⬜ **P10-12** 論理バックアップ + 監査ログエクスポート

### Phase 11: REPORT3 ステップウィザード化 + 共通レイアウトパターン整備(S5 参照画像監査由来)

- ✅ **P11-01** デザイントークン拡張(brand.report3 グラデ + status セマンティック + radius card/cardLg + pill-active/done/warn/urgent)
- ✅ **P11-02** 共通 `<Stepper>` `<StepFooter>` コンポーネント(react-specialist a4b0、約 280 行)
- ✅ **P11-03** 共通 `<LineItemTable>` (react-specialist ae46、約 430 行、decimal.js)
- ✅ **P11-04** 共通 `<DocumentPreview type="estimate|invoice">` (react-specialist a5ac、約 280 行、A4 縦比率、印影 SVG fallback)
- ✅ **P11-05** `<PhotoGrid>` (component-library-specialist a30f、約 240 行、camera capture)
- ✅ **P11-06** `<SiteInfoPanel>` `<QuickTips>` (react-specialist a5ac、175 + 75 行、details 折りたたみ)
- ✅ **P11-07** `<SidebarFooterWidget>` (component-library-specialist a30f、約 130 行、ダーク用)
- ✅ **P11-14**(部分実施) KpiCard / AlertCard リファイン(数値 32px / 左バー 6px / status セマンティック使用)
- 🔄 **P11-08** REPORT3 入力 6 ステップウィザード化(/sp/report3/new 全面改修 + /pc/report3/new 新規)
- 🔄 **P11-09** REPORT3 下書き保存機能 + 一覧画面
- ⬜ **P11-10** ステップ間バリデーション + エラー表示の精緻化(P11-08/09 と統合)
- ⬜ **P11-11** REPORT3 クイック入力 RPC + モバイル簡易入力 UI
- ✅ **P11-12** REPORT3 ロゴ運用統一(全 PC 画面サイドバー上部固定、acfd specialist)
- ✅ **P11-13** アイコン体系の Lucide 統一(全 13 メニュー、acfd specialist)
- ⬜ **P11-14**(残作業) Tag セマンティック追加 + 既存ページの新コンポーネント差し替え
- ⬜ **P11-15** 角丸 / シャドウのトーン揃え(各既存ページ)

### Phase 12: 画面密度の参照画像準拠化(9 画面の大幅改修 + 補助タスク)

- ✅ **P12-01** ダッシュボード再構成(配車マップ埋込 / 月次グラフ / クエストサマリー / 今日タスク等、a40a specialist 83k tokens、10 補助コンポーネント新規)
- ⬜ **P12-02** 案件管理 2-pane 化(/pc/projects 全面改修)
- ⬜ **P12-03** スケジュール画面新設(/pc/schedules、DnD + キーボード fallback)
- ⬜ **P12-04** 配車マップ新設(/pc/dispatch-map、Google Maps + PostGIS)
- ⬜ **P12-05** 原価管理画面新設(/pc/cost、Materialized View + 月次再集計 + PDF)
- ⬜ **P12-06** 見積書 2-pane + 4 ステッパー化(クラウドサイン送信ボタン)
- ⬜ **P12-07** 請求書 2-pane + 4 ステッパー化 + 入金ランキング
- ⬜ **P12-08** 通知 2-pane 化(severity 列追加 + notification_actions)
- ⬜ **P12-09** クエスト・バッジ画面新設(/pc/quests-badges、teams テーブル新設)
- ⬜ **P12-10** 車両・工具統合(/pc/fleet、alcohol_checks 等 4 法令テーブル新設)
- ⬜ **P12-11** モバイル ホーム画面改修(/sp/home、出退勤大ボタン + クイック入力)
- ⬜ **P12-12** migration 0017(11 新規テーブル + 4 既存拡張 + 5 ビュー + 5 関数)
- ⬜ **P12-13** ステータスタグセマンティック化(pill-active / pill-done)
- ⬜ **P12-14** チームレベルゲージのデータソース整備(team_progress_view)
- ⬜ **P12-15** KpiCard リファイン(数値 32px、アイコン横並び)
- ⬜ **P12-16** AlertCard リファイン(左バー 6px)
- ⬜ **P12-17** ダッシュボード「今日のタスク」テーブル
- ⬜ **P12-18** ダッシュボード「直近の通知」カード
- ⬜ **P12-19** ダッシュボード「稼働状況」棒グラフ
- ⬜ **P12-20** ダッシュボード「売上/原価/利益月次」3 系列グラフ
- ⬜ **P12-21** ダッシュボード「よく使うアクション」フッター
- ⬜ **P12-22** マリオ風 vs 実地理マップ併存設計の実装(別メニュー化)

---

## 🚀 次セッション(S5)でやること

### 開始前チェック
1. このファイル(`PROGRESS.md`)を最初に読む
2. `MASTER-PLAN.md` で **P3-C**(現場マップ画面)の詳細を確認
3. `SESSION-LOG.md` の S4 を確認
4. `git status` で前回未コミットがないか確認

### ✅ migration 0012 / 0013 + seed は Supabase に適用済み

2026-05-10 S4 終了後、Supabase MCP コネクタ経由で適用完了:
- migration 0012 (points_system) ✅
- seed 0012 (point_rules 6件 + rewards 6件) ✅
- migration 0013 (status_system) ✅
- seed 0013 (title_definitions 12件 + special_abilities 8件) ✅

`/pc/points` `/pc/profile/status` 共に DB エラーなく動作可能。

### S5 でやること(Phase 3-C: 現場マップ画面)

**目玉機能の 1 つ**。デモ v4.0 の Mario 風 WORLD MAP を本番データで再現。

1. **P3-C-01**: マイグレーション 0014(`projects` に `area_group` / `is_boss_stage` / `map_position_x/y` / `icon` カラム追加)
2. **P3-C-02**: `/pc/projects/map` ページ
3. **P3-C-03**: ししまるキャラマーカー(SVG レイヤー)
4. **P3-C-04**: 現場詳細ポップアップ
5. **P3-C-05**: マップエディタ(管理者用、編集画面)

**並列 specialist 化の機会**:
- map ページの SVG ノード描画 → react-specialist
- ポップアップ UI → interaction-designer
- エディタ(ドラッグ&ドロップ位置設定)→ react-specialist

### 持ち越しタスク
- **P3-B-08**: `/pc/users` 一覧に Lv / 主要称号 / 今月pt 列を追加
- **P3-B-03**: スキルパラメータ算出ロジック(現状 placeholder)

### S5 完了の目安
- マイグレーション 0014 が Supabase に適用される
- `/pc/projects/map` が表示される(WORLD タブ + ノード + 進捗別配色)
- ノードクリック → 現場詳細ポップアップ
- 管理者向けマップエディタで現場の位置を設定可能
- ビルド通過 + PROGRESS.md / SESSION-LOG.md 更新 + コミット

---

## 旧: 次セッション(S4)でやること【完了済み・参考保存】

### 開始前チェック
1. このファイル(`PROGRESS.md`)を最初に読む
2. `MASTER-PLAN.md` で **P3-B**(パワプロ風ステータス画面)の詳細を確認
3. `SESSION-LOG.md` の S3 を確認
4. `git status` で前回未コミットがないか確認

### ⚠️ 重要: 次セッション開始時にやること

**マイグレーション 0012 (ポイント管理)を Supabase に適用する**。
ローカルに `supabase/migrations/0012_points_system.sql` を作成済み。
適用方法は 2 通り:

**方法 A. Supabase Dashboard SQL Editor 経由(手動、確実)**
1. https://supabase.com/dashboard/project/{your-project-id}/sql で
   `0012_points_system.sql` の中身を貼り付けて実行
2. 続いて `seed/0012_seed_points.sql` を実行(初期データ投入)

**方法 B. Supabase CLI(自動、推奨)**
```bash
supabase db push
```

適用しないと `/pc/points` でテーブル不在エラーになります。

### S4 でやること(Phase 3-B: パワプロ風ステータス画面)

ゲーミフィケーションの目玉機能。最も視覚的インパクトが大きい。

1. **P3-B-01**: マイグレーション 0013(称号・スキル関連)
   - `title_definitions` / `titles_granted` / `skill_parameters` / `special_abilities` / `user_abilities`
2. **P3-B-02**: シード(称号 12件 + 特殊能力 8件)
3. **P3-B-03**: スキルパラメータ算出ロジック
   - 6 軸: 技術力 / 判断力 / 安全 / 報連相 / 体力 / 責任感
   - 既存 DB から計算可能なものから先に実装、不足は固定値で許容
4. **P3-B-04**: `/pc/profile/status` ページ(パワプロ風画面)
5. **P3-B-05**: SVG レーダーチャートコンポーネント
6. **P3-B-06**: 称号付与モーダル(管理者用)
7. **P3-B-07**: 称号獲得演出オーバーレイ
8. **P3-B-08**: 全社員一覧ページ強化(Lv / 称号 / 今月pt 列追加)

### S4 完了の目安
- マイグレーション 0013 が Supabase に適用される
- `/pc/profile/status` でキャラ画面が表示される
- レーダーチャートが滑らかに描画される
- 既存 `/pc/profile` から「ステータス画面を見る」リンクで遷移可能
- ビルド通過 + PROGRESS.md / SESSION-LOG.md 更新 + コミット

---

## 🛠️ 直近の作業詳細

### 最終セッション: S1(Phase 1 ビジュアル基盤)— 2026-05-10
完了タスク: P1-01 〜 P1-07(7タスク)

**変更ファイル**:
- `tailwind.config.ts` — `p1-p4`/`gold/silver/bronze` カラー、glow shadow、keyframes、animations 追加
- `src/app/globals.css` — `:root` トークン、`.pill-p*`、`.data-table`、`.wf-note`、`prefers-reduced-motion` 対応追加
- `src/components/ui/KpiCard.tsx` — 新規(左4pxバー + 角アイコン + 値 + trend)
- `src/components/ui/AlertCard.tsx` — 新規(0件で null, 横並びアラート)
- `src/components/ui/ProgressBar.tsx` — 新規(auto配色対応)
- `src/components/ui/HpBar.tsx` — 新規(進捗率で色変化、低残量パルス)
- `src/components/ui/DataTable.tsx` — 新規(汎用ラッパー + columns ベースの簡易版)
- `src/components/ui/Tag.tsx` — 新規(p1-p4/gold/silver/bronze + 既存系の variant)
- `src/components/ui/index.ts` — barrel export

**動作確認**: `npm run build` 通過 ✅

### S0(計画策定)— 2026-05-10
- リビルド計画ファイル一式作成

---

## 📝 Decisions Log

| 日付 | 内容 | 影響タスク |
|---|---|---|
| 2026-05-10 | 全フェーズ完全実装で進める(畠中様 D 案) | 全 |
| 2026-05-10 | ししまる AI はルールベース → 必要に応じて Claude API 連携(P2-06) | P2-06 |
| 2026-05-10 | ゲーミフィケーションは現時点でのベストプラクティスで実装。クライアント確認後に大幅修正可能性あり。**設計指針**: ①実業務KPIと連動(架空ポイントではなく安全・出来高・期限遵守等の実数値)②個人ランキングだけでなくチーム達成を強調③表彰・承認による Recognition を中心(金銭報酬は補助的)④進捗(自分比較)を主、順位を従⑤opt-out 機能を全ユーザーに付与⑥失敗を罰しない設計(コンボ途切れの「赦し」期間 etc) | P3-A 全般 / P3-B 全般 |
| 2026-05-10 | P1-08(既存ページ差し替え)は P2 と並行で実施。ダッシュボードを新コンポーネントで作ることが他ページのリファレンスになる。 | P1-08 |
| 2026-05-10 | Phase 3 から疑似 specialist 化を導入(Task subagent_type: general-purpose に `.claude/agents/*.md` の役割を演じさせる)。Phase 1〜2 は単独実装で継続。 | P3 全般 |
| 2026-05-10 | フォルダリネーム実行(`Claude-Code-Game-Studios` → `sakuraOSシステム開発用`)+ テンプレ由来ファイルを `docs/_template-archive/` へ集約。 | 全(パス参照のみ) |
| 2026-05-10 | **設計図 12 項目の照合監査を実施**。Phase 5(CORE 業務補完)/ Phase 6(GENKA + GAIKYO)/ Phase 7(外部 SaaS 連携)/ Phase 8(ゲーミフィケーション完成)/ Phase 9(ロール別画面ガード徹底)/ Phase 10(汎用ファイル管理 + ロール別アクセス制御)を MASTER-PLAN.md に追加。総タスク 43 → 約 110 に拡張。**A 案: 全面拡張で進める**(畠中様確認済)。 | 全 |
| 2026-05-10 | **ファイル管理は Google Drive 風(フォルダ階層 + ロール別アクセス制御)で実装**。既存の安全書類 / 元請テンプレート / 領収書写真は段階的に汎用ファイル管理へ統合する方針。バージョニング + 監査ログも必須(畠中様要件)。 | Phase 10 |
| 2026-05-10 | **現場マップにマリオ風ステージナンバリング(1-1, 1-2)+ 従業員配置レイヤーを必須化**。WORLD = area_group / STAGE = 同 area 内の連番。従業員がどの案件に配置されているかを地図で俯瞰できることが本要件のキー。詳細仕様はクライアント秋元様と詰めるが、導入確定。モバイル版マップ(`/sp/map`)も必須。Phase 3-C を 5 → 8 タスクに拡張。 | Phase 3-C |
| 2026-05-10 | **🔥 全作業の必須プロセス**: タスク着手前に毎回「これがベストプラクティスか?」を確認すること。実装方式 / 命名 / セキュリティ / アクセシビリティ / パフォーマンス / 保守性 を毎タスクのサブ AC として組み込む。`.claude/agents/*.md` を読んで該当 specialist の規律を当てる時も同様。 | 全タスク |
| 2026-05-11 | **参照データ画像 12 枚 監査(S5)**。畠中様より「全 PNG を読み取って UI/UX/デザイン/システム構造を全部模倣せよ、エージェントフル稼働可、トークン惜しまず」の指示。4 specialist(brand-director/interaction-designer/screen-designer/systems-analyst)を並列起動、172k tokens 消費、本格的な設計分析完了。**Phase 11(REPORT3 ステップウィザード化 + 共通レイアウトパターン整備、15 タスク)** と **Phase 12(画面密度の参照画像準拠化、22 タスク)** を追加。総タスク数 120 → 約 147。 | 全 |
| 2026-05-11 | **マリオ風 STAGE マップ vs 実地理 Google Maps を別画面として併存**。マリオ風(Phase 3-C)= ゲーミフィケーション装飾、実地理(Phase 12-04)= 配車業務オペレーション。両者のメニュー分離。 | Phase 3-C / Phase 12 |
| 2026-05-11 | **見積書 / 請求書を 2-pane + 4 ステッパー + ライブプレビューに大改修**。共通の `<DocumentPreview>` `<LineItemTable>` を抽出して 1 ソース化(HTML プレビュー + PDF テンプレ統一)。 | Phase 12-06/07 |
| 2026-05-11 | **車両 + 工具を統合した /pc/fleet 新画面**(既存の /pc/vehicles + /pc/tools は redirect で残す)。alcohol_checks(道交法準拠)/ vehicle_inspections / disaster_response_kits / vehicle_radio_logs の 4 法令テーブルを新設。 | Phase 12-10 |
| 2026-05-11 | **migration 0017 計画**: 11 新規テーブル + 4 既存拡張 + 5 ビュー + 5 関数。Phase 5 既存計画の tasks / attendance_punches / work_assignments を 0017 で先行投入する方針。 | Phase 12-12 |
| 2026-05-11 | **🔥 重大方針確定: 参照画像 12 枚への完全準拠を最優先方針とする**。<br>**廃止: Phase 3-C(マリオ風 STAGE マップ)/ Phase 3-D(ボスHPモニター TV 画面)** — 参照画像にないため。<br>**保持: Phase 3-E(幹部育成スキルツリー)** — 畠中様判断で残す。<br>**実装戦略**: 既存ページを直接書換え(B 案、本番に随時反映)、並走実装は不要。<br>**着手順序**: Phase 11 共通基盤先行(P11-01〜07 を最初のセッションで)→ Phase 11 後半 → Phase 12 各画面 → Phase 7/9/10/8。<br>**クライアント報告**: 方針変更通知は一旦不要(進捗良ければ次回打ち合わせで自然に説明)。<br>**実装方針**: エージェントフル活用、トークン惜しまず、specialist 並列起動。 | 全タスク |
| 2026-05-10 | **さくらししまるの口調を「現代口語(〜だよ / 〜してね)」に統一**。旧 じゃ口調(おる/じゃ/ぞ)を全面廃止。**機能と乖離した文言は使わない**(例:「現場が動き出したら教えてくれるかの」は削除 — システムは日報提出を自動検知するため、ユーザーに「教える」アクションは不要だった誤解誘発フレーズ)。**さくらししまるは現状ルールベースのみで Claude API 未統合**であることも CLAUDE.md / コメントに明記。 | Phase 2 / 4 / 8 |
| 2026-05-10 | **Claude API 統合の設計のみ確定(ADR-0002 策定)**。実装は有料 API 系統合フェーズ(全 110 タスクの最後)で行う。畠中様の確認:①AI 個人評価 OK、②横展開差別化に強い意志あり、③秘匿性担保設計で社内ポリシークリア可能。**ハイブリッド設計**(ルールベース層 + Claude API 層)を採用、PII 匿名化レイヤー必須、フォールバック必須、月予算上限あり。**P8-09 着手直前にクライアント説明資料を Claude が再提示する義務**(P8-09h)。詳細は `docs/architecture/adr-0002-shishimaru-ai-integration.md`。 | Phase 8 P8-09 |

---

## 🚨 ブロッカー / 未解決事項

- [x] ~~**フォルダリネーム未実施**~~ → **2026-05-10 S1.6 で実施済み**。
  `Claude-Code-Game-Studios` → `sakuraOSシステム開発用` に変更。あわせてテンプレ由来
  ファイルを `docs/_template-archive/` へ集約済み。詳細は `docs/rebuild/FOLDER-RENAME.md`。
- [ ] **GitHub PAT のローテーション** — `git remote -v` で確認した remote URL に
  Personal Access Token が埋め込まれていた。漏洩リスクがあるため、GitHub > Settings >
  Developer settings から該当 PAT を revoke + 再生成 + remote 更新を推奨。

---

## 🔗 参考デモ

クライアント評価済みデモのソース:
- HTML: `C:\Users\liim1\Desktop\システム開発関連\sakura_os_v4\sakura-os-vercel\public\index.html`
- CSS: `C:\Users\liim1\Desktop\システム開発関連\sakura_os_v4\sakura-os-vercel\public\css\base.css`(他 pawapro.css / screens.css)

各タスク着手時に該当部分のコードを参考にしつつ、本番アーキテクチャ(Server Components + Server Actions + RLS)に合わせて移植する。
