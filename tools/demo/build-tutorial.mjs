/**
 * 体験版(チュートリアル兼デモプレイ)を作る。デモ動画と同じ流れ(9 章)を、もっと細かい手順で。そのあとに、実行予算 → 施工中の予実 → 追加工事の台帳 → 完工の比較(4 章)が続く。
 *
 *   node tools/demo/build-tutorial.mjs                 … 画面を操作して撮り、HTML を作る(データが変わる)
 *   node tools/demo/build-tutorial.mjs --render-only   … 前回の写真で HTML だけ作り直す(データは変わらない)
 *
 * 本物の画面を自動で操作しながら、手順ごとに次のものを記録し、1 つの HTML(写真を中に埋め込む。メールで送れる)にまとめる。
 *   - 画面の写真
 *   - 次に押す所の位置(見る人は光っている所を押して進む)
 *   - 画面の見方(番号つきの説明。写真の上の番号と、右の説明が対応する)
 *
 * - 出力: tools/demo/out/sakura-os-taiken.html(社員の実名が写るので、リポジトリには入れない)
 * - 撮るとデータが変わる(CSV 取込・見積・契約・手配・日報・承認)。撮り終えたら
 *   supabase/demo/demo-reset-after-recording.sql を流して戻す(撮影と同時に流さない)
 * - 前提は record-demo.mjs と同じ(開発サーバー・クイックログイン・デモデータ)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, BASE_DATE, OUT, PREP, ROOT, SIZE, addDays, field, md, phonePageHtml, signIn } from "./demo-lib.mjs";

const CHAPTERS = ["ホーム", "原価表", "見積作成", "見積書", "契約書", "案件", "手配", "現場のスマホ", "事務所で確認", "実行予算", "施工中の予実", "追加工事の台帳", "完工の比較"];
const steps = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** 押す所が画面の中に入るよう、真ん中あたりまで動かす(見えていれば動かさない) */
async function bringIntoView(target) {
  await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 20) el.scrollIntoView({ block: "center" });
  });
  await pause(250);
}

/** 画面の中の位置を、写真に対する割合(0〜1)にする。画面の外なら null */
async function boxOf(locator, pad = 6) {
  const b = await locator.boundingBox();
  if (!b || b.y + b.height < 0 || b.y > SIZE.height || b.x > SIZE.width) return null;
  const x = Math.max(0, b.x - pad);
  const y = Math.max(0, b.y - pad);
  return {
    x: x / SIZE.width,
    y: y / SIZE.height,
    w: Math.min(SIZE.width - x, b.width + pad * 2) / SIZE.width,
    h: Math.min(SIZE.height - y, b.height + pad * 2) / SIZE.height,
  };
}

/**
 * いまの画面を 1 手順として記録する。
 * @param target 次に押す所(無ければ「次へ」で進む手順)
 * @param notes  画面の見方 [[場所, 説明], ...]。見つからない・画面の外のものは載せない
 * @param focus  押す所が無いとき、画面の中に入れておきたい所
 */
async function step(page, { chapter, title, body, target, action, notes = [], focus }) {
  let box = null;
  if (target) {
    await target.waitFor();
    await bringIntoView(target);
    box = await boxOf(target);
  } else if (focus) {
    await focus.waitFor();
    await bringIntoView(focus);
  }
  const marks = [];
  for (const [loc, text] of notes) {
    const one = loc.first();
    if ((await one.count()) === 0) { console.warn(`   (見方が見つからない: ${text.slice(0, 20)}…)`); continue; }
    const nb = await boxOf(one, 3);
    if (!nb) { console.warn(`   (見方が画面の外: ${text.slice(0, 20)}…)`); continue; }
    marks.push({ ...nb, text });
  }
  await page.mouse.move(-10, -10); // マウスのホバーが写らないように
  await pause(200);
  const jpg = await page.screenshot({ type: "jpeg", quality: 82 });
  steps.push({ chapter, title, body, action: action ?? null, box, notes: marks, img: `data:image/jpeg;base64,${jpg.toString("base64")}` });
  console.log(`${String(steps.length).padStart(2)}. [${CHAPTERS[chapter]}] ${title}(見方 ${marks.length})`);
}

async function goto(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await pause(300);
}
const nav = (page, name) => page.locator("nav").getByRole("link", { name, exact: true }).first();
const txt = (scope, text) => scope.getByText(text, { exact: typeof text === "string" });

// ====================== 手順 ======================

async function run(page) {
  const DAY2 = addDays(BASE_DATE, 1);

  // ---------- 1. ホーム ----------
  await signIn(page, "事務");
  await goto(page, "/pc/home");
  await step(page, {
    chapter: 0,
    title: "朝いちばんに開く「ホーム」",
    body: "事務の方がログインすると、まずこの画面が開きます。今日やること・承認待ち・今日の現場が 1 画面にまとまっているので、朝はここを見れば一日の段取りが分かります。\nまずは、仕入先の単価を入れる「原価表」から見ていきます。",
    notes: [
      [txt(page, "本日の日報の入力率"), "今日の日報を、作業員の何割が入れたか。入れていない人が多いと、ひと目で分かります"],
      [txt(page, "日報の承認待ち"), "8 時間を超えた日報など、事務所の確認が必要な日報の数"],
      [txt(page, "今日のやること"), "承認待ちの確認など、今日のうちに片付けることの一覧"],
      [txt(page, "本日の稼働現場"), "今日、人が入っている現場。手配表と日報から自動で出ます"],
      [txt(page, "現場別の稼働"), "現場ごとの、今日の手配の人数・日報の人数・今月の作業時間"],
    ],
    target: nav(page, "原価表"),
    action: "左の「原価表」を押す",
  });

  // ---------- 2. 原価表 ----------
  await goto(page, "/pc/cost-items");
  const chip = (name) => page.getByRole("button", { name, exact: true });
  await step(page, {
    chapter: 1,
    title: "原価表: 材料の仕入単価の一覧",
    body: "原価表は、見積を作るときに使う「材料の仕入単価」の一覧です。品番・品名・規格・単位・仕入単価・仕入先が並びます。\n次は、仕入先から新しい単価表が届いたときの取り込みです。",
    notes: [
      [page.getByRole("columnheader", { name: "仕入単価" }), "見積の「原価」になる仕入単価"],
      [page.getByRole("columnheader", { name: "仕入先" }), "どこから仕入れる材料か"],
    ],
  });
  const drop = page.locator('section[aria-labelledby="import-title"] > div').first();
  await step(page, {
    chapter: 1,
    title: "仕入先の単価表を、CSV のまま取り込む",
    body: "仕入先から届いた単価表(CSV)を、ここに置くだけで取り込めます。手で打ち直す必要はありません。列の並びが仕入先ごとに違っても、列の名前から自動で読み取ります。",
    target: drop,
    action: "CSV を置く場所を押す(体験版では見本の CSV が入ります)",
  });
  await page.locator('input[type="file"][aria-label="原価表の CSV ファイル"]').setInputFiles(join(ROOT, "public/samples/genka-sample.csv"));
  await page.getByText("取り込み内容の確認").waitFor();
  await pause(500);
  await page.getByText("取り込み内容の確認").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pause(300);
  await step(page, {
    chapter: 1,
    title: "取り込む前に、中身を確認できる",
    body: "いきなり上書きはしません。取り込む前に、何が増えて、何の単価が変わるのかを確認できます。",
    notes: [
      [page.getByRole("list", { name: "列の対応" }), "CSV のどの列を、品番・品名・単価などとして読んだか"],
      [txt(page, "新しい材料"), "原価表に無かった材料の数(新しく増えます)"],
      [txt(page, "単価が変わる材料"), "単価が変わる材料の数。下の表で、前の単価・新しい単価・何 % 上がったかが分かります"],
      [txt(page, "読めなかった行"), "書き方がおかしくて読めなかった行。あれば行番号と理由が出ます"],
    ],
    target: page.getByRole("button", { name: "この内容で原価表を更新する" }),
    action: "「この内容で原価表を更新する」を押す",
  });
  await page.getByRole("button", { name: "この内容で原価表を更新する" }).click();
  await page.getByRole("status").first().waitFor();
  await pause(500);
  await page.locator("#list-title").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pause(300);
  await step(page, {
    chapter: 1,
    title: "原価表が新しい単価になりました",
    body: "単価が変わった材料には「改定」、新しく増えた材料には「新規」の印が付きます。前の単価も記録に残るので、いつ・いくら上がったかを後から確認できます。CSV を取り込んだあと、分類(バルブ・継手 など)ごとに確認することもできます。\n次は、この原価表を使って見積を作ります。",
    notes: [
      [page.getByText(/^改定/), "単価が変わった材料。何 % 上がったか(下がったか)も出ます"],
      [txt(page, "新規"), "今回の取り込みで新しく増えた材料"],
      [chip("すべて"), "分類ごとに絞り込むボタン。取り込んだあと、バルブだけ・継手だけ、のように種類ごとに単価を確かめられます"],
    ],
    target: nav(page, "見積・請求"),
    action: "左の「見積・請求」を押す",
  });

  // ---------- 3. 見積作成 ----------
  await goto(page, "/pc/estimates");
  await step(page, {
    chapter: 2,
    title: "見積の一覧",
    body: "これまでに作った見積が並びます。お客様・工事名・金額・状態(作成中・提出済み・受注・失注 など)が一覧で分かります。\n新しい見積を作ってみましょう。",
    target: page.getByRole("link", { name: /新規見積/ }),
    action: "「+ 新規見積」を押す",
  });
  await goto(page, "/pc/estimates/new");
  await step(page, {
    chapter: 2,
    title: "見積の作成画面",
    body: "左で内容を入れると、右の枠に利益がその場で出る作りです。上から順に入れていきます。\nまずお客様を選びます。お客様は、登録してある一覧から選ぶだけです。",
    notes: [
      [txt(page, "基本情報"), "お客様・工事名・工期など。見積書と契約書にそのまま載ります"],
      [txt(page, "この見積で受注すると"), "この見積で受注したときの利益(粗利)が、入力に合わせてその場で出ます"],
    ],
    target: field(page, "お客様", "select"),
    action: "「お客様」を押す(体験版では 長町ハウス を選びます)",
  });
  await field(page, "お客様", "select").selectOption({ label: "有限会社 長町ハウス" });
  await pause(300);
  await step(page, {
    chapter: 2,
    title: "工事名と工事場所を入れる",
    body: "工事名と工事場所を入れます。ここで入れた文字が、見積書・契約書・案件にそのまま引き継がれるので、同じことを何度も書く必要はありません。",
    target: field(page, "工事名"),
    action: "「工事名」を押す(体験版では 長町 共同住宅 給排水設備改修工事 と入ります)",
  });
  await field(page, "工事名").fill("長町 共同住宅 給排水設備改修工事");
  await field(page, "工事場所").fill("仙台市太白区長町 5丁目");
  await pause(300);
  await step(page, {
    chapter: 2,
    title: "工期を入れる",
    body: "着工予定と完工予定を入れると、工期の日数が自動で出ます。この日数は、現場経費(車両・駐車場・消耗品など)の計算にも使われます。",
    target: field(page, "着工予定"),
    action: "「着工予定」を押す(体験版では 12 日間の工期が入ります)",
  });
  await field(page, "着工予定").fill(addDays(BASE_DATE, 14));
  await field(page, "完工予定").fill(addDays(BASE_DATE, 25));
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "材料を足す",
    body: "工期の日数(12 日間)が出ました。発行日と有効期限も自動で入っています。\n次に材料を足します。",
    notes: [[page.getByText(/^工期 \d+日間/), "着工〜完工から自動で出た工期の日数"]],
    target: page.getByRole("button", { name: "材料を追加" }),
    action: "「+ 材料を追加」を押す",
  });
  await page.getByRole("button", { name: "材料を追加" }).click();
  await pause(300);
  const matSel = (i) => page.getByLabel(`材料 ${i} 行目の材料`);
  await step(page, {
    chapter: 2,
    title: "材料は、原価表から選ぶ",
    body: "材料の欄を押すと、原価表の材料が分類ごとに並んで出ます。選ぶだけで、品名・規格・単位・仕入単価が入ります。",
    target: matSel(1),
    action: "材料の欄を押す(体験版では 硬質塩ビ管 VP 20A を選びます)",
  });
  await matSel(1).selectOption({ label: "硬質塩ビ管 VP 20A×4m" });
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "仕入単価と見積単価が、自動で入る",
    body: "選んだ材料の仕入単価(原価)が入り、上乗せ率を足した見積単価が自動で計算されます。あとは数量を入れるだけです。",
    notes: [
      [page.getByRole("columnheader", { name: "原価単価" }), "原価表から入った仕入単価"],
      [page.getByRole("columnheader", { name: "上乗せ率 %" }), "原価にどれだけ上乗せするか。行ごとに変えられます"],
      [page.getByRole("columnheader", { name: "見積単価" }), "原価 × 上乗せ率 で自動計算(10 円単位に切り上げ)"],
    ],
    target: page.getByLabel("材料 1 行目の数量"),
    action: "「数量」を押す(体験版では 18 本が入ります)",
  });
  await page.getByLabel("材料 1 行目の数量").fill("18");
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "金額と粗利も、行ごとに出る",
    body: "数量を入れると、その行の金額と粗利(利益)が出ます。材料ごとに、いくら儲かるのかが分かります。\n同じように、残りの材料も足していきます。",
    notes: [
      [page.getByRole("columnheader", { name: "金額" }).first(), "見積単価 × 数量。お客様に出す金額"],
      [page.getByRole("columnheader", { name: "粗利" }).first(), "この行で出る利益(金額 − 原価)"],
    ],
    target: page.getByRole("button", { name: "材料を追加" }),
    action: "「+ 材料を追加」を押す(体験版では残りの 4 つの材料がまとめて入ります)",
  });
  const more = [
    ["硬質塩ビ管 VP 50A×4m", "8"],
    ["DV継手 90°エルボ 100A", "10"],
    ["ボールバルブ 20A", "6"],
    ["キッチン混合水栓 シングルレバー 壁付", "2"],
  ];
  for (const [k, [label, qty]] of more.entries()) {
    const i = k + 2;
    if ((await matSel(i).count()) === 0) await page.getByRole("button", { name: "材料を追加" }).click();
    await matSel(i).selectOption({ label });
    await page.getByLabel(`材料 ${i} 行目の数量`).fill(qty);
  }
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "人工(職人さんの手間)を入れる",
    body: "材料が 5 つ入りました。次は人工(にんく)です。職種を選ぶと 1 人工あたりの原価が入るので、何人工かかるかを入れるだけです。",
    notes: [
      [page.getByRole("columnheader", { name: "職種" }), "配管工 など。職種ごとに 1 人工あたりの原価が決まっています"],
    ],
    target: page.getByLabel("人工 1 行目の人工数"),
    action: "「人工数」を押す(体験版では 14 人工が入ります)",
  });
  await page.getByLabel("人工 1 行目の人工数").fill("14");
  await pause(400);
  await page.getByLabel("上乗せ率を一括で").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await pause(300);
  await step(page, {
    chapter: 2,
    title: "右の枠で、利益がその場で分かる",
    body: "右の枠は「この見積で受注したら、いくら儲かるか」です。材料・人工・経費それぞれの見積額・原価・粗利と、合計の粗利率が出ます。目標の粗利率に届かないときは、あといくら必要かも出ます。\n上乗せ率をまとめて変えてみましょう。",
    notes: [
      [page.getByText(/^粗利\(利益/), "この見積で受注したときの利益の合計"],
      [page.getByText(/^目標まで/), "目標の粗利率(右上で変えられます)に届くまで、あといくら必要か"],
      [txt(page, "見積金額(税抜)"), "お客様に出す金額。消費税と税込合計も自動で出ます"],
    ],
    target: page.getByLabel("上乗せ率を一括で"),
    action: "「上乗せ率を一括で」を押す(体験版では 35% にして、全部の材料に当てはめます)",
  });
  await page.getByLabel("上乗せ率を一括で").fill("35");
  await page.getByRole("button", { name: "全行に適用" }).click();
  await pause(600);
  await step(page, {
    chapter: 2,
    title: "上乗せ率を変えると、金額と粗利がすぐ変わる",
    body: "材料の上乗せ率がすべて 35% になり、見積金額と粗利が変わりました。計算はすべて自動なので、電卓や表計算はいりません。\nこの内容で保存します。",
    target: page.getByRole("button", { name: "見積を保存する" }),
    action: "「見積を保存する」を押す",
  });
  await page.getByRole("button", { name: "見積を保存する" }).click();
  await page.waitForURL(/\/pc\/estimates\/[0-9a-f-]{36}(\?|$)/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 2,
    title: "保存すると、見積番号が自動で付く",
    body: "見積番号は保存したときに自動で付きます(月ごとの通し番号)。ここから、お客様に出す見積書を作れます。",
    notes: [[page.getByText(/SKR_M_\d+/), "自動で付いた見積番号"]],
    target: page.getByRole("link", { name: /見積書を見る/ }),
    action: "「見積書を見る」を押す",
  });

  // ---------- 4. 見積書 ----------
  await page.getByRole("link", { name: /見積書を見る/ }).click();
  await page.waitForURL(/\/document/);
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 3,
    title: "お客様に出す見積書が、そのまま出来上がる",
    body: "会社の住所・電話・担当者・印鑑も入った見積書です。印刷や PDF でそのまま出せます。原価や粗利は載りません。\n原価と粗利は、さきほどの見積作成の画面だけで確認できます。お客様に間違って渡さないよう、その画面は印刷しても原価・粗利が出ません。\nお客様から注文をもらえたら、この見積から契約書を作ります。",
    notes: [
      [page.getByText("PDF(お客様向け)"), "PDF のファイルにして、メールで送れます"],
      [page.getByText("印鑑と印字の設定"), "社印・担当者印を押すかどうかなどを選べます"],
      [page.getByRole("note").filter({ hasText: "原価・粗利は載りません" }), "原価・粗利は見積書には載せず、見積作成の画面だけで見ます"],
      [page.getByText(/^〒985-0823/), "会社の住所・電話は、自社情報の設定から自動で入ります"],
    ],
    target: page.getByRole("link", { name: /契約書を作る/ }),
    action: "「契約書を作る」を押す",
  });

  // ---------- 5. 契約書 ----------
  await page.getByRole("link", { name: /契約書を作る/ }).click();
  await page.waitForURL(/\/contract/);
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 4,
    title: "見積の内容が、そのまま契約書に入る",
    body: "お客様・工事名・工事場所・工期・請負代金は、見積から自動で入ります。契約日と支払条件を選ぶだけで、下の契約書に反映されます。\n支払条件を選んでみましょう。",
    notes: [
      [page.getByLabel("契約日"), "契約日。今日の日付が入っています"],
      [page.getByText(/収入印紙の目安/), "請負代金から、貼る収入印紙の金額の目安が自動で出ます"],
      [page.getByText(/^注文者/), "お客様に渡す契約書の本文。右上の「契約書を印刷」で印刷できます"],
    ],
    target: page.getByLabel("支払条件"),
    action: "「支払条件」を押す(体験版では 着手時30%・完成時70% を選びます)",
  });
  await page.getByLabel("支払条件").selectOption({ label: "着手時30%・完成時70%" });
  await pause(600);
  await step(page, {
    chapter: 4,
    title: "契約を記録して、受注にする",
    body: "選んだ支払条件が、下の契約書にすぐ反映されます。\nこのボタンを押すと、見積が「受注」になり、工事の案件も自動でできます。",
    target: page.getByRole("button", { name: "契約を記録して受注にする" }),
    action: "「契約を記録して受注にする」を押す",
  });
  await page.getByRole("button", { name: "契約を記録して受注にする" }).click();
  await page.getByText("契約を記録し、見積を「受注」にしました").waitFor({ timeout: 60_000 });
  await pause(400);
  await step(page, {
    chapter: 4,
    title: "受注と同時に、案件ができました",
    body: "見積から案件(工事)へ、入力のし直しはいりません。工事名・お客様・工期・金額がそのまま引き継がれます。\nできた案件を見てみましょう。",
    target: page.getByRole("link", { name: "案件を見る" }),
    action: "「案件を見る」を押す",
  });

  // ---------- 6. 案件 ----------
  await page.getByRole("link", { name: "案件を見る" }).click();
  await page.waitForURL(/\/pc\/projects\//);
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 5,
    title: "案件の詳細: 1 つの工事のすべて",
    body: "いま受注した長町の工事の案件です。工事の基本情報と、その工事のお金(請負金額・見積・請求・原価)、人工の予定と実績が 1 画面にまとまっています。",
    notes: [
      [page.getByRole("heading", { name: "基本情報" }), "状態・責任者・元請け・現場住所。住所は Google マップで開けます"],
      [page.getByRole("heading", { name: "人工予実" }), "予定の人工と、日報から出た実際の人工。工事が予定より手間取っていないかが分かります"],
      [page.getByRole("heading", { name: /売上原価集計/ }), "請負金額・見積・請求・原価・粗利が、自動で集まります"],
    ],
    target: nav(page, "案件管理"),
    action: "左の「案件管理」を押す",
  });
  await goto(page, "/pc/projects");
  await step(page, {
    chapter: 5,
    title: "すべての工事の状況が、一覧に",
    body: "見積中・工事中・完了など、すべての案件が並びます。いま受注した長町の工事も入っています。\n次は、どの現場に誰が行くかを決める「手配」です。",
    notes: [
      [page.getByLabel("案件名・元請け・現場名・責任者・コードで検索"), "案件名・元請け・責任者などで探せます"],
      [page.getByRole("columnheader", { name: "ステータス" }), "見積・受注・工事中・完了 などの状態。ここで変えられます"],
      [page.getByRole("columnheader", { name: "請負金額" }), "工事ごとの請負金額。上の枠に、工事中の合計も出ます"],
    ],
    target: nav(page, "スケジュール"),
    action: "左の「スケジュール」を押す",
  });

  // ---------- 7. 手配 ----------
  await goto(page, `/pc/schedules?week=${BASE_DATE}`);
  await page.getByRole("button", { name: "週", exact: true }).click().catch(() => {});
  await pause(500);
  const openDay = page.getByRole("button", { name: `${md(DAY2)} の人員割当を開く` }).first();
  await step(page, {
    chapter: 6,
    title: "手配表: どの現場に、誰が、何人行くか",
    body: `今週の現場が縦に、日付が横に並びます。各日の枠に、必要な人数と割り当てた人数が出ます。人が足りない日は赤く出ます(${md(DAY2)} の多賀城工場は 3 人必要なのに 2 人)。\n足りない日を開いてみましょう。`,
    notes: [
      [page.getByRole("button", { name: "次の週へ" }), "週を切り替えられます"],
      [page.getByText(/^9\/10名/), "その日に必要な人数のうち、何人割り当てたか"],
      [page.getByText("未解決の不足・競合"), "人の足りない現場や、同じ人の二重の手配が、ここにまとめて出ます"],
    ],
    target: openDay,
    action: `${md(DAY2)} の「人員割当」を押す`,
  });
  await openDay.click();
  await page.waitForLoadState("networkidle");
  await pause(600);
  await page.evaluate(() => scrollTo(0, 0));
  const assign = page.getByRole("button", { name: /を入れる$/ }).first();
  await step(page, {
    chapter: 6,
    title: "日ごとの人員割当",
    body: "その日の現場と、待機中(どこにも入っていない)の人が並びます。上の「やること」に、足りない現場と、その日に空いている人が出ます。ボタンを押すだけで、その人が現場に入ります。",
    notes: [
      [page.getByText(/^\d+\/\d+\(.\)のやること/), "足りない現場と、入れられる人。上から押していけば手配が終わります"],
      [page.getByText(/^待機中/), "その日、どこにも入っていない人。押してから空いた枠を押すか、ドラッグでも動かせます"],
    ],
    target: assign,
    action: "緑の「+ ○○を入れる」を押す",
  });
  await assign.click();
  await page.waitForLoadState("networkidle");
  await pause(1500);
  await page.evaluate(() => scrollTo(0, 0));
  await step(page, {
    chapter: 6,
    title: "人数がそろいました",
    body: `${md(DAY2)} の多賀城工場が 3 人そろい、赤い表示が消えました。同じ人を同じ時間に 2 つの現場へ入れることはできないので、二重の手配も防げます。\n手配はクラフトバンクの社員の方がそのまま並ぶので、新しく覚え直すことはありません。\n次は、現場の作業員のスマホを見てみます。`,
  });

  // ---------- 8. 現場のスマホ ----------
  await signIn(page, "作業員");
  await page.route(`${BASE}/__demo-phone`, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: phonePageHtml(`${BASE}/sp/report3/new`, { kicker: "現場の作業員のスマホ", heading: "現場からは<br>スマホで日報を 1 回入れるだけ" }),
    }),
  );
  await goto(page, "/__demo-phone");
  const phone = page.frameLocator("#phone");
  await phone.locator("#projectId").waitFor();
  await step(page, {
    chapter: 7,
    title: "作業員は、スマホで日報(REPORT3)を入れる",
    body: "現場の作業員が入力するのは、この日報だけです。今日の現場を選び、作業の種類と時間を選んで送ります。\nまず現場を選びます。",
    notes: [
      [phone.getByText("作業日", { exact: true }), "作業日。今日の日付が最初から入っています"],
    ],
    target: phone.locator("#projectId"),
    action: "「現場」を押す(体験版では 多賀城工場 を選びます)",
  });
  await phone.locator("#projectId").selectOption({ label: "多賀城工場 プロセス配管工事" });
  await pause(400);
  const selects = phone.locator("fieldset select");
  await step(page, {
    chapter: 7,
    title: "作業の種類を選ぶ(大分類)",
    body: "作業の種類は、大分類 → 中分類 → 小分類 の順に選びます。選べるのは会社で決めた作業だけなので、書き方がそろい、集計にそのまま使えます。",
    target: selects.nth(0),
    action: "「大分類」を押す(体験版では 配管 を選びます)",
  });
  await selects.nth(0).selectOption("配管");
  await pause(400);
  await step(page, {
    chapter: 7,
    title: "中分類・小分類を選ぶ",
    body: "大分類を選ぶと、その中の作業だけが次の欄に出ます。迷わずに選べます。",
    target: selects.nth(1),
    action: "「中分類」を押す(体験版では 冷却水 → 配管施工 を選びます)",
  });
  await selects.nth(1).selectOption("冷却水");
  await pause(300);
  await selects.nth(2).selectOption("配管施工");
  await pause(400);
  const slider = phone.locator('fieldset input[type="range"]').first();
  await step(page, {
    chapter: 7,
    title: "作業時間は、つまみを動かすだけ",
    body: "文字を打たなくても、つまみで時間を入れられます(30 分きざみ)。手袋をしたままでも操作しやすい作りです。\n1 日に 2 つの作業をしたときは「もう 1 行追加」で分けて入れられます。",
    target: slider,
    action: "つまみを押す(体験版では 9.5 時間にします)",
  });
  await slider.fill("9.5");
  await pause(500);
  const submit = phone.getByRole("button", { name: "提出する" });
  await step(page, {
    chapter: 7,
    title: "最後に「提出する」",
    body: "合計の時間が出ます。8 時間を超えた日は、残業として事務所の承認待ちに入ることが、送る前に分かります。",
    notes: [[phone.getByText(/^合計/), "その日の作業時間の合計と、8 時間を超えたときのお知らせ"]],
    target: submit,
    action: "「提出する」を押す",
  });
  await submit.click();
  // 提出のあとは、本物の画面(出した日報の画面と「日報を提出しました」)をそのまま撮る
  const submitted = phone.getByRole("status").filter({ hasText: "日報を提出しました" });
  await submitted.waitFor({ timeout: 30_000 });
  await pause(400);
  await step(page, {
    chapter: 7,
    title: "日報が、すぐ事務所に届く",
    body: "提出すると、出した日報の内容がそのまま出ます。この時点で、事務所のパソコンにも届いています。紙の日報を集めて打ち直す手間がなくなります。\n事務所の画面に戻って確かめましょう。",
    notes: [
      [submitted, "提出できたことのお知らせ"],
      [phone.getByText("要承認", { exact: true }).first(), "いまの状態。8 時間を超えたので、承認待ちに入りました"],
    ],
  });

  // ---------- 9. 事務所で確認 ----------
  await signIn(page, "事務");
  await goto(page, "/pc/approvals");
  const row = page.getByRole("row", { name: /山田 太郎/ });
  await step(page, {
    chapter: 8,
    title: "届いた日報を確認する",
    body: "いま送った山田さんの日報(9.5 時間)が、承認待ちに入っています。内容がおかしいときは、理由をつけて作業員に差し戻せます。\n差戻しの画面を開いてみましょう(体験版では実際には差し戻しません)。",
    notes: [
      [page.getByText(/8時間超の作業日報/), "8 時間を超えた日報だけが、ここに並びます"],
      [row.getByRole("cell", { name: "山田 太郎" }), "いまスマホから送った日報"],
    ],
    target: row.getByRole("button", { name: "差戻し" }),
    action: "山田さんの行の「差戻し」を押す",
  });
  await row.getByRole("button", { name: "差戻し" }).click();
  await pause(400);
  const reason = page.locator("textarea").first();
  await reason.fill("作業時間の内訳を、もう 1 行に分けて入れてください");
  await pause(300);
  await step(page, {
    chapter: 8,
    title: "差し戻すときは、理由を書く",
    body: "差し戻すときは理由を書きます。作業員は理由を見て、日報を直して出し直せます。電話で確認し合う手間が減ります。\n今回は差し戻さずに、承認します。",
    notes: [[reason, "差し戻す理由。作業員に届きます"]],
    target: page.getByRole("button", { name: "キャンセル" }),
    action: "「キャンセル」を押す",
  });
  await page.getByRole("button", { name: "キャンセル" }).click();
  await pause(400);
  await step(page, {
    chapter: 8,
    title: "問題なければ「承認」",
    body: "内容に問題がなければ「承認」を押すだけです。",
    target: row.getByRole("button", { name: "承認" }),
    action: "山田さんの行の「承認」を押す",
  });
  await row.getByRole("button", { name: "承認" }).click();
  await row.waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  await pause(800);
  await step(page, {
    chapter: 8,
    title: "承認しました",
    body: "承認した日報は、案件ごとの作業時間(人工の実績)に積み上がり、原価の集計に使われます。\n最後にホームに戻ります。",
    target: nav(page, "ホーム"),
    action: "左の「ホーム」を押す",
  });
  await goto(page, "/pc/home");
  await step(page, {
    chapter: 8,
    title: "見積 → 契約 → 手配 → 日報 が、ひとつにつながる",
    body: "日報の入力率が上がり、今日の稼働現場に多賀城工場が出ました。\n原価表から見積、契約、案件、手配、現場の日報まで、同じデータが流れていくので、同じことを 2 回入力することがありません。",
    notes: [
      [txt(page, "本日の日報の入力率"), "山田さんの日報が入り、入力率が上がりました"],
      [txt(page, "本日の稼働現場"), "日報が出た多賀城工場が、今日の稼働現場に出ました"],
    ],
    target: nav(page, "案件管理"),
    action: "左の「案件管理」を押す(体験版では 多賀城工場 の案件を開きます)",
  });

  // ---------- 10. 実行予算 ----------
  const P_ACTIVE = "de000000-0000-4000-8002-000000000005"; // 多賀城工場 プロセス配管工事(工事中)
  const P_DONE = "de000000-0000-4000-8002-000000000002"; // 杜の子保育園 給水管更新工事(完工)
  await goto(page, `/pc/projects/${P_ACTIVE}`);
  const budgetLink = page.getByRole("link", { name: "実行予算を開く" });
  await step(page, {
    chapter: 9,
    title: "案件から、お金の管理の画面を開く",
    body: "ここからは、工事のお金の流れを見ていきます。見積で決めた原価が、受注のあと・工事中・完工でどう動いたかを、同じ案件の中で追えます。\n案件の詳細に、4 つの入口があります。まず実行予算を開きます。",
    notes: [
      [budgetLink, "受注したあとに、あらためて原価の予算を組む画面"],
      [page.getByRole("link", { name: "予実を開く" }), "工事中に、使った原価と、これから使う見込みを見る画面"],
      [page.getByRole("link", { name: "追加工事の台帳を開く" }), "追加工事・仕様変更を、原価と請求の対で残す画面"],
      [page.getByRole("link", { name: "完工の比較を開く" }), "工事が終わったあとに、見積から実績までを並べる画面"],
    ],
    target: budgetLink,
    action: "「実行予算を開く」を押す",
  });
  await goto(page, `/pc/projects/${P_ACTIVE}/budget`);
  await step(page, {
    chapter: 9,
    title: "実行予算: 見積の積算を、そのまま引き継ぐ",
    body: "実行予算は、受注した見積の積算(材料・人工・経費)を引き継いで作ります。打ち直しはありません。\n受注のあとに人工や仕入単価を見直したら、ここで数字を直します。見積時の数字が横に残るので、どこをどう変えたかが後から分かります。確定した版は変えられず、見直すときは次の版を作ります。",
    notes: [
      [txt(page, "受注金額(税抜)"), "この工事の請負金額"],
      [txt(page, "見積時の予定原価"), "見積を作ったときの原価の合計"],
      [txt(page, "予算上の粗利"), "実行予算どおりに進んだときの粗利と粗利率"],
      [page.locator("#budget-table-title"), "労務費・外注費・材料費・諸経費ごとに、見積時と実行予算を並べた表"],
    ],
  });

  // ---------- 11. 施工中の予実 ----------
  await goto(page, `/pc/projects/${P_ACTIVE}/actuals`);
  await step(page, {
    chapter: 10,
    title: "施工中の予実: 使った原価が、自動で集まる",
    body: "工事中に使った原価は、自動で集まります。労務費は現場の日報から、材料費・外注費は仕入の請求から、経費は領収書から数えるので、原価のために入力し直すことはありません。\nさきほどスマホから出した日報も、ここに入っています。",
    notes: [
      [txt(page, "発生済みの原価"), "いままでに使った原価。実行予算の何 % を使ったかも出ます"],
      [txt(page, "完成時の予想原価"), "このまま進むと、完成時に原価がいくらになるか"],
      [txt(page, "完成時の予想粗利"), "完成時に残る粗利の予想。工事が終わる前に、赤字の気配に気づけます"],
    ],
  });
  const actualsTable = page.locator("#actuals-table-title");
  await actualsTable.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pause(300);
  await step(page, {
    chapter: 10,
    title: "「残りの見込み」を入れると、完成時の粗利が分かる",
    body: "担当の方が入れるのは、費目ごとの「残りの見込み」(これからいくら掛かりそうか)だけです。発生済みと足して、完成時の予想と、予算との差がその場で出ます。\n予算を超えそうな費目は、赤と + の文字で出ます。工事の途中で手を打てます。",
    notes: [
      [page.getByRole("columnheader", { name: "発生済み" }), "日報・仕入の請求・領収書から、自動で集めた数字"],
      [page.getByRole("columnheader", { name: "残りの見込み" }), "ここだけ手で入れます"],
      [page.getByRole("columnheader", { name: "予算との差" }), "完成時の予想 − 実行予算。超えると +(赤)"],
    ],
    focus: actualsTable,
  });
  await page.evaluate(() => scrollTo(0, 0));
  const changesLink = page.getByRole("link", { name: "追加工事の台帳を開く" }).first();
  await step(page, {
    chapter: 10,
    title: "追加工事は、売上にも反映される",
    body: "工事の途中で出た追加工事は、台帳に残します。元請けと合意できた追加請求は、売上に足して粗利を出します。\n台帳を開いてみましょう。",
    notes: [[page.getByText(/^追加工事・仕様変更 \d+ 件/), "台帳の件数と、まだ合意していない分のお知らせ"]],
    target: changesLink,
    action: "「追加工事の台帳を開く」を押す",
  });

  // ---------- 12. 追加工事の台帳 ----------
  await goto(page, `/pc/projects/${P_ACTIVE}/changes`);
  await step(page, {
    chapter: 11,
    title: "追加工事・仕様変更は、原価と請求を対で残す",
    body: "追加工事や仕様変更は、口頭で頼まれて、請求を忘れたり、金額が決まらないまま工事が進んだりしがちです。\nこの台帳では、1 行に「追加でかかる原価」と「追加で請求する額」を並べて残します。請求額がまだ決まっていない行は、赤と「未定」の文字で目立たせるので、請求もれに気づけます。",
    notes: [
      [page.getByText(/請求額が未定の行が/), "金額が決まっていない追加工事があると、上に注意が出ます"],
      [txt(page, "合意済みの追加請求(税抜)"), "元請けと合意できた追加請求の合計。予実の売上に足されます"],
      [page.getByRole("columnheader", { name: "追加原価" }), "追加でかかる原価"],
      [page.getByRole("columnheader", { name: "追加請求額" }), "追加で請求する額。決まっていなければ「未定」"],
      [page.getByRole("columnheader", { name: "合意状況" }), "協議中 / 合意済み / 請求しない(自社負担)"],
    ],
  });

  // ---------- 13. 完工の比較 ----------
  await goto(page, `/pc/projects/${P_DONE}/completion`);
  await step(page, {
    chapter: 12,
    title: "完工の比較: 見積から実績まで、4 つの時点を並べる",
    body: "工事が終わったら、最終原価を確定します。ここでは、先月に完工した「杜の子保育園 給水管更新工事」を見ます。\n見積時 → 実行予算 → 施工中の見込み → 実績 の粗利率を横に並べるので、どの段階で粗利が下がったかが一目で分かります。この工事は、実行予算で人工を見直して上がり、最後に実績で下がりました。",
    notes: [
      [txt(page, "売上(税抜)"), "受注金額に、合意済みの追加請求を足した売上"],
      [txt(page, "最終原価"), "確定した最終の原価と、実行予算との差"],
      [txt(page, "実績粗利率"), "実績の粗利率。見積時の粗利率と比べられます"],
      [page.locator("#margin-flow-title"), "4 つの時点の粗利率。前の段階から何ポイント動いたかが出ます"],
    ],
  });
  const fourPoint = page.locator("#four-point-title");
  await fourPoint.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pause(300);
  await step(page, {
    chapter: 12,
    title: "どの費目で差が出たかが分かる",
    body: "費目ごとに、4 つの時点の原価を 1 つの表に並べます。この工事は、労務費が実行予算を 45,000 円超え、予算に無かった外注費が 38,000 円かかったことが分かります。\n「なぜ粗利が減ったのか」を、感覚ではなく数字で振り返れます。",
    notes: [
      [page.getByRole("columnheader", { name: "施工中の見込み" }), "工事の途中で立てた、完成時の予想"],
      [page.getByRole("columnheader", { name: "実績(最終原価)" }), "確定した最終の原価"],
      [page.getByRole("columnheader", { name: "実行予算との差" }), "実績 − 実行予算。超えると +(赤)"],
    ],
    focus: fourPoint,
  });
  const memo = page.getByRole("heading", { name: "振り返りのメモ" });
  await memo.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await pause(300);
  await step(page, {
    chapter: 12,
    title: "振り返りを残して、次の見積に生かす",
    body: "表の下には、実行予算から差が出た費目が、差の大きい順に並びます。その下に、確定のときの振り返りのメモを残せます。「撤去の人工を多めに見る」のような気づきを、次の見積に生かせます。\n\nこれで体験版は終わりです。原価表 → 見積 → 契約 → 手配 → 日報 → 実行予算 → 予実 → 完工 まで、同じデータがつながっているので、同じことを 2 回入力せずに、工事ごとの粗利まで追えます。",
    notes: [
      [page.locator("#gap-title"), "実行予算から差が出た費目を、差の大きい順に並べます"],
      [memo, "どこで差が出たか、次の見積に生かすこと"],
    ],
    focus: memo,
  });
}

// ====================== 実行 ======================
// --render-only: 画面は操作せず、前回撮った写真(out/tutorial-data.json)で HTML だけ作り直す(表示部分を直したとき用。データは変わらない)
const RENDER_ONLY = process.argv.includes("--render-only");
const DATA_FILE = join(OUT, "tutorial-data.json");
mkdirSync(OUT, { recursive: true });

let data;
if (RENDER_ONLY) {
  data = JSON.parse(readFileSync(DATA_FILE, "utf8"));
} else {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await context.addInitScript(PREP);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  try {
    await run(page);
  } catch (e) {
    await page.screenshot({ path: join(OUT, "tutorial-failed.png") }).catch(() => {});
    console.error("止まりました:", e.message);
    process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
  }
  data = { chapters: CHAPTERS, steps, builtAt: new Date().toISOString() };
  if (!process.exitCode) writeFileSync(DATA_FILE, JSON.stringify(data));
}
if (!process.exitCode) {
  const template = readFileSync(join(ROOT, "tools/demo/tutorial-viewer.html"), "utf8");
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const to = join(OUT, "sakura-os-taiken.html");
  writeFileSync(to, template.replace("/*__TUTORIAL_DATA__*/null", () => json));
  console.log(`体験版: ${to}(${data.steps.length} 手順)`);
}
