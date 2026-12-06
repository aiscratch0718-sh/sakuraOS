/**
 * 体験版(チュートリアル兼デモプレイ)を作る。デモ動画と同じ流れ(9 章)。
 *
 *   node tools/demo/build-tutorial.mjs                 … 画面を操作して撮り、HTML を作る(データが変わる)
 *   node tools/demo/build-tutorial.mjs --render-only   … 前回の写真で HTML だけ作り直す(データは変わらない)
 *
 * 本物の画面を自動で操作しながら、手順ごとに「画面の写真」と「次に押す所の位置」を記録し、
 * 1 つの HTML(写真を中に埋め込む。メールで送れる)にまとめる。見る人は光っている所を押して進む。
 *
 * - 出力: tools/demo/out/sakura-os-taiken.html(社員の実名が写るので、リポジトリには入れない)
 * - 撮るとデータが変わる(CSV 取込・見積・契約・手配・日報・承認)。撮り終えたら
 *   supabase/demo/demo-reset-after-recording.sql を流して戻す
 * - 前提は record-demo.mjs と同じ(開発サーバー・クイックログイン・デモデータ)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, BASE_DATE, OUT, PREP, ROOT, SHOW_PHONE_DONE, SIZE, addDays, field, md, phonePageHtml, signIn } from "./demo-lib.mjs";

const CHAPTERS = ["ホーム", "原価表", "見積作成", "見積書", "契約書", "案件", "手配", "現場のスマホ", "事務所で確認"];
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

/**
 * いまの画面を 1 手順として記録する。
 * @param target 次に押す所(無ければ「次へ」で進む手順)
 */
async function step(page, { chapter, title, body, target, action }) {
  let box = null;
  if (target) {
    await target.waitFor();
    await bringIntoView(target);
    const b = await target.boundingBox();
    if (b) {
      const pad = 6;
      const x = Math.max(0, b.x - pad);
      const y = Math.max(0, b.y - pad);
      box = {
        x: x / SIZE.width,
        y: y / SIZE.height,
        w: Math.min(SIZE.width - x, b.width + pad * 2) / SIZE.width,
        h: Math.min(SIZE.height - y, b.height + pad * 2) / SIZE.height,
      };
    }
  }
  await page.mouse.move(-10, -10); // マウスのホバーが写らないように
  await pause(200);
  const jpg = await page.screenshot({ type: "jpeg", quality: 82 });
  steps.push({ chapter, title, body, action: action ?? null, box, img: `data:image/jpeg;base64,${jpg.toString("base64")}` });
  console.log(`${String(steps.length).padStart(2)}. [${CHAPTERS[chapter]}] ${title}`);
}

async function goto(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await pause(300);
}
const nav = (page, name) => page.locator("nav").getByRole("link", { name, exact: true }).first();

// ====================== 手順 ======================

async function run(page) {
  const DAY2 = addDays(BASE_DATE, 1);

  // --- 1. ホーム
  await signIn(page, "事務");
  await goto(page, "/pc/home");
  await step(page, {
    chapter: 0,
    title: "朝いちばんに開く「ホーム」",
    body: "事務の方がログインすると、まずこの画面が開きます。今日の日報の入力状況、承認待ちの日報、今日の稼働現場、今日やることが 1 画面にまとまっています。\nまずは、仕入先の単価を入れる「原価表」から見ていきます。",
    target: nav(page, "原価表"),
    action: "左の「原価表」を押す",
  });

  // --- 2. 原価表
  await goto(page, "/pc/cost-items");
  const drop = page.locator('section[aria-labelledby="import-title"] > div').first();
  await step(page, {
    chapter: 1,
    title: "仕入先の単価表を、CSV のまま取り込む",
    body: "原価表は、見積を作るときの材料の仕入単価です。仕入先から届いた単価表(CSV)を、ここに置くだけで取り込めます。手で打ち直す必要はありません。",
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
    body: "新しく増える材料と、単価が変わる材料が分かれて出ます。値上がりした材料は、前の単価と並べて表示されるので、一目で分かります。",
    target: page.getByRole("button", { name: "この内容で原価表を更新する" }),
    action: "「この内容で原価表を更新する」を押す",
  });
  await page.getByRole("button", { name: "この内容で原価表を更新する" }).click();
  await page.getByRole("status").first().waitFor();
  await page.evaluate(() => scrollTo(0, 0));
  await pause(500);
  await step(page, {
    chapter: 1,
    title: "原価表が新しい単価になりました",
    body: "前の単価も記録に残るので、いつ・いくら上がったかを後から確認できます。\n次は、この原価表を使って見積を作ります。",
    target: nav(page, "見積・請求"),
    action: "左の「見積・請求」を押す",
  });

  // --- 3. 見積作成
  await goto(page, "/pc/estimates");
  await step(page, {
    chapter: 2,
    title: "見積の一覧",
    body: "これまでに作った見積が並びます(お客様・工事名・金額・状態)。新しい見積を作ってみましょう。",
    target: page.getByRole("link", { name: /新規見積/ }),
    action: "「+ 新規見積」を押す",
  });
  await goto(page, "/pc/estimates/new");
  await step(page, {
    chapter: 2,
    title: "お客様と工事の内容を入れる",
    body: "お客様は一覧から選びます。工事名・工事場所・工期を入れると、見積書や契約書にそのまま載ります。",
    target: field(page, "お客様", "select"),
    action: "「お客様」を押す(体験版では 長町ハウス の工事が入ります)",
  });
  await field(page, "お客様", "select").selectOption({ label: "有限会社 長町ハウス" });
  await field(page, "工事名").fill("長町 共同住宅 給排水設備改修工事");
  await field(page, "工事場所").fill("仙台市太白区長町 5丁目");
  await field(page, "着工予定").fill(addDays(BASE_DATE, 14));
  await field(page, "完工予定").fill(addDays(BASE_DATE, 25));
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "材料を、原価表から選ぶ",
    body: "工期を入れると、日数が自動で出ます(現場経費の日数にも使われます)。\n次に材料を足します。材料は原価表から選ぶので、仕入単価は自動で入ります。",
    target: page.getByRole("button", { name: "材料を追加" }),
    action: "「+ 材料を追加」を押す(体験版では 5 つの材料が入ります)",
  });
  const materials = [
    ["硬質塩ビ管 VP 20A×4m", "18"],
    ["硬質塩ビ管 VP 50A×4m", "8"],
    ["DV継手 90°エルボ 100A", "10"],
    ["ボールバルブ 20A", "6"],
    ["キッチン混合水栓 シングルレバー 壁付", "2"],
  ];
  for (const [i, [label, qty]] of materials.entries()) {
    const sel = page.getByLabel(`材料 ${i + 1} 行目の材料`);
    if ((await sel.count()) === 0) await page.getByRole("button", { name: "材料を追加" }).click();
    await sel.selectOption({ label });
    await page.getByLabel(`材料 ${i + 1} 行目の数量`).fill(qty);
  }
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "原価と見積単価が、自動で入る",
    body: "材料を選ぶと「原価単価」が入り、上乗せ率を足した「見積単価」と「金額」「粗利」がその場で計算されます。\n次に、職人さんの手間(人工)を入れます。",
    target: page.getByLabel("人工 1 行目の人工数"),
    action: "人工の「人工数」を押す(体験版では 14 人工が入ります)",
  });
  await page.getByLabel("人工 1 行目の人工数").fill("14");
  await pause(400);
  await page.getByLabel("上乗せ率を一括で").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await step(page, {
    chapter: 2,
    title: "右の枠で、利益がその場で分かる",
    body: "右の枠に、この見積で受注したときの粗利(利益)と粗利率が出ます。目標の粗利率に届かないときは「あといくら」も表示されます。\n上乗せ率をまとめて変えてみましょう。",
    target: page.getByLabel("上乗せ率を一括で"),
    action: "「上乗せ率を一括で」を押す(体験版では 35% にして全行に適用します)",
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
    body: "見積番号は保存したときに自動で付きます。ここから、お客様に出す見積書を作れます。",
    target: page.getByRole("link", { name: /見積書を見る/ }),
    action: "「見積書を見る」を押す",
  });

  // --- 4. 見積書
  await page.getByRole("link", { name: /見積書を見る/ }).click();
  await page.waitForURL(/\/document/);
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 3,
    title: "お客様に出す見積書が、そのまま出来上がる",
    body: "会社の住所・電話・印鑑も入った見積書です。印刷や PDF でそのまま出せます。お客様向けなので、原価や粗利は載りません。\n同じ見積から、社内用も出せます。",
    target: page.getByRole("link", { name: "社内用(原価・粗利も表示)" }),
    action: "「社内用」を押す",
  });
  await page.getByRole("link", { name: "社内用(原価・粗利も表示)" }).click();
  await page.waitForLoadState("networkidle");
  await pause(400);
  await step(page, {
    chapter: 3,
    title: "社内用には、原価と粗利も載る",
    body: "社内用は、行ごとの原価と粗利まで載った見積書です。社内の確認や、社長への報告に使えます。\nお客様から注文をもらえたら、この見積から契約書を作ります。",
    target: page.getByRole("link", { name: /契約書を作る/ }),
    action: "「契約書を作る」を押す",
  });

  // --- 5. 契約書
  await page.getByRole("link", { name: /契約書を作る/ }).click();
  await page.waitForURL(/\/contract/);
  await page.waitForLoadState("networkidle");
  await step(page, {
    chapter: 4,
    title: "見積の内容が、そのまま契約書に入る",
    body: "お客様・工事名・工期・請負代金は、見積から自動で入ります。収入印紙の目安も出ます。\n支払条件を選んでみましょう。",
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
    body: "見積から案件(工事)へ、入力のし直しはいりません。工事名・お客様・工期・金額がそのまま引き継がれます。\n案件の一覧を見てみましょう。",
    target: nav(page, "案件管理"),
    action: "左の「案件管理」を押す",
  });

  // --- 6. 案件
  await goto(page, "/pc/projects");
  await step(page, {
    chapter: 5,
    title: "すべての工事の状況が、一覧に",
    body: "見積中・工事中・完了など、すべての案件が並びます。いま受注した長町の工事も入っています。\n次は、どの現場に誰が行くかを決める「手配」です。",
    target: nav(page, "スケジュール"),
    action: "左の「スケジュール」を押す",
  });

  // --- 7. 手配
  await goto(page, `/pc/schedules?week=${BASE_DATE}`);
  const openDay = page.getByRole("button", { name: `${md(DAY2)} の人員割当を開く` }).first();
  await step(page, {
    chapter: 6,
    title: "手配表: どの現場に、誰が、何人行くか",
    body: `今週の現場と、そこに行く人が並びます。人が足りない日は赤く出ます(${md(DAY2)} の多賀城工場は 3 人必要なのに 2 人)。\n足りない日を開いてみましょう。`,
    target: openDay,
    action: `${md(DAY2)} の日を押す`,
  });
  await openDay.click();
  await page.waitForLoadState("networkidle");
  await pause(600);
  const assign = page.getByRole("button", { name: /を入れる$/ }).first();
  await page.evaluate(() => scrollTo(0, 0));
  await step(page, {
    chapter: 6,
    title: "足りない現場に、空いている人を入れる",
    body: "上の「やること」に、足りない現場と、その日に空いている人が出ます。ボタンを押すだけで、その人が現場に入ります。\n(人を押してから空いた枠を押す、パソコンならドラッグ、でも動かせます)",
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
    body: `${md(DAY2)} の多賀城工場が 3 人そろい、赤い表示が消えました。同じ人を同じ時間に 2 つの現場へ入れることはできないので、二重の手配も防げます。\n次は、現場の作業員のスマホを見てみます。`,
  });

  // --- 8. 現場のスマホ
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
    target: phone.locator("#projectId"),
    action: "「現場」を押す(体験版では 多賀城工場 を選びます)",
  });
  await phone.locator("#projectId").selectOption({ label: "多賀城工場 プロセス配管工事" });
  await pause(400);
  const selects = phone.locator("fieldset select");
  await step(page, {
    chapter: 7,
    title: "作業の種類を、3 つ選ぶだけ",
    body: "大分類 → 中分類 → 小分類 の順に選びます。選べるのは会社で決めた作業だけなので、書き方がそろい、集計にそのまま使えます。",
    target: selects.nth(0),
    action: "「大分類」を押す(体験版では 配管 / 冷却水 / 配管施工 を選びます)",
  });
  await selects.nth(0).selectOption("配管");
  await pause(300);
  await selects.nth(1).selectOption("冷却水");
  await pause(300);
  await selects.nth(2).selectOption("配管施工");
  await pause(400);
  const slider = phone.locator('fieldset input[type="range"]').first();
  await step(page, {
    chapter: 7,
    title: "作業時間は、つまみを動かすだけ",
    body: "文字を打たなくても、つまみで時間を入れられます。手袋をしたままでも操作しやすい作りです。",
    target: slider,
    action: "つまみを押す(体験版では 9.5 時間にします)",
  });
  await slider.fill("9.5");
  await pause(500);
  const submit = phone.getByRole("button", { name: "提出する" });
  await step(page, {
    chapter: 7,
    title: "最後に「提出する」",
    body: "8 時間を超えた日は、残業として事務所の承認待ちに入ります。",
    target: submit,
    action: "「提出する」を押す",
  });
  await submit.click();
  await page.waitForFunction(() => !document.querySelector("#phone")?.contentWindow?.location.pathname.includes("/report3/new"), null, { timeout: 30_000 });
  await page.evaluate(SHOW_PHONE_DONE, "多賀城工場 プロセス配管工事・9.5 時間");
  await pause(300);
  await step(page, {
    chapter: 7,
    title: "日報が、すぐ事務所に届く",
    body: "送った日報は、その場で事務所のパソコンに届きます。紙の日報を集めて打ち直す手間がなくなります。\n事務所の画面に戻って確かめましょう。",
  });

  // --- 9. 事務所で確認
  await signIn(page, "事務");
  await goto(page, "/pc/approvals");
  const row = page.getByRole("row", { name: /山田 太郎/ });
  await step(page, {
    chapter: 8,
    title: "届いた日報を、その場で承認",
    body: "いま送った山田さんの日報(9.5 時間)が、承認待ちに入っています。内容を確かめて「承認」を押すだけです。おかしいときは理由をつけて差し戻せます。",
    target: row.getByRole("button", { name: "承認" }),
    action: "山田さんの行の「承認」を押す",
  });
  await row.getByRole("button", { name: "承認" }).click();
  await row.waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  await pause(800);
  await step(page, {
    chapter: 8,
    title: "承認しました",
    body: "承認した日報は、案件ごとの作業時間に積み上がり、原価の集計に使われます。\n最後にホームに戻ります。",
    target: nav(page, "ホーム"),
    action: "左の「ホーム」を押す",
  });
  await goto(page, "/pc/home");
  await step(page, {
    chapter: 8,
    title: "見積 → 契約 → 手配 → 日報 が、ひとつにつながる",
    body: "今日の稼働現場に多賀城工場が出て、日報の入力率も上がりました。\n原価表から見積、契約、案件、手配、現場の日報まで、同じデータが流れていくので、同じことを 2 回入力することがありません。",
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
