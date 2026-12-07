/**
 * スマホ版の体験版を作る: 現場の作業員がスマホで日報を出し、現場リーダーがスマホで承認するまで。
 *
 *   node tools/demo/build-tutorial-sp.mjs                 … スマホの画面を操作して撮り、HTML を作る(データが変わる)
 *   node tools/demo/build-tutorial-sp.mjs --render-only   … 前回の写真で HTML だけ作り直す(データは変わらない)
 *
 * パソコン版(build-tutorial.mjs)と同じ表示部分(tutorial-viewer.html)を、縦長の写真で使う。
 * 撮った写真と手順は out/tutorial-sp-data.json に残し、PDF 資料(build-proposal-sp.mjs)も同じものから作る。
 *
 * - 出力: tools/demo/out/sakura-os-taiken-sp.html(リポジトリには入れない)
 * - 撮るとデータが変わる(テスト用の作業員「山田 太郎」の日報 1 件と、その承認)。撮り終えたら
 *   supabase/demo/demo-reset-after-recording.sql を流して戻す(撮影と同時に流さない)。承認の記録は監査ログに残る
 * - 前提は build-tutorial.mjs と同じ(開発サーバー・クイックログイン・デモデータ)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, OUT, PREP, ROOT, signIn } from "./demo-lib.mjs";

/** スマホの画面の大きさ(写真はこの 2 倍の細かさで撮る) */
const VIEW = { width: 390, height: 780 };
const CHAPTERS = ["スマホのホーム", "日報を書く", "提出する", "リーダーが承認"];
const PROJECT = "多賀城工場 プロセス配管工事";
const WORKER = "山田 太郎";

const META = {
  phone: true,
  docTitle: "SAKURA OS 体験版(スマホ)— 現場の日報",
  headerTitle: "SAKURA OS 体験版(スマホ)",
  kicker: "さくら株式会社さま向け 体験版(スマホの画面)",
  coverTitle: "現場のスマホで、<br>日報を出すところを触ってみる",
  coverLead:
    "作業員の方のスマホの画面を、実際の写真で作った体験版です。<strong>オレンジの枠で囲まれ、矢印が指している所を押す</strong>と、次の画面に進みます。<strong>青い番号</strong>は画面の見方で、右の説明と対応しています。約 5 分で、日報を出して、現場リーダーが承認するまでを確かめられます。",
  endTitle: "現場で入れるのは、<br>この日報だけです",
  endBody: [
    "作業員の方は、現場と作業の種類を選び、時間をつまみで決めて出すだけです。文字を打つのは、書きたいときのメモだけです。",
    "出した日報は、その場で事務所に届きます。この時間が、工事ごとの労務費になり、施工中の予実や完工の比較にそのまま使われます。",
  ],
};

const steps = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** 押す所・見てほしい所を、下のメニューに隠れない位置まで動かす */
async function bringIntoView(target) {
  await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 60 || r.bottom > innerHeight - 90) el.scrollIntoView({ block: "center" });
  });
  await pause(250);
}

/** 画面の中の位置を、写真に対する割合(0〜1)にする。画面の外なら null */
async function boxOf(locator, pad = 5) {
  const b = await locator.boundingBox();
  if (!b || b.y + b.height < 0 || b.y > VIEW.height) return null;
  const x = Math.max(0, b.x - pad);
  const y = Math.max(0, b.y - pad);
  return {
    x: x / VIEW.width,
    y: y / VIEW.height,
    w: Math.min(VIEW.width - x, b.width + pad * 2) / VIEW.width,
    h: Math.min(VIEW.height - y, b.height + pad * 2) / VIEW.height,
  };
}

/**
 * いまの画面を 1 手順として記録する。
 * @param target 次に押す所(無ければ「次へ」で進む手順)
 * @param notes  画面の見方 [[場所, 説明], ...]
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
  await pause(200);
  const jpg = await page.screenshot({ type: "jpeg", quality: 84 });
  steps.push({ chapter, title, body, action: action ?? null, box, notes: marks, img: `data:image/jpeg;base64,${jpg.toString("base64")}` });
  console.log(`${String(steps.length).padStart(2)}. [${CHAPTERS[chapter]}] ${title}(見方 ${marks.length})`);
}

async function goto(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await pause(400);
}
const txt = (scope, text) => scope.getByText(text, { exact: typeof text === "string" });
/** 選択肢のうち、まだ選んでいない最初のもの(「選択してください」は除く)を選び、その名前を返す */
async function pickFirst(select, prefer) {
  const labels = (await select.locator("option").allTextContents()).map((s) => s.trim()).filter((s) => s && s !== "選択してください");
  const label = prefer && labels.includes(prefer) ? prefer : labels[0];
  await select.selectOption({ label });
  await pause(350);
  return label;
}

// ====================== 手順 ======================

async function run(page) {
  // ---------- 1. スマホのホーム ----------
  await signIn(page, "作業員");
  await goto(page, "/sp/home");
  const toReport = page.locator('a[href="/sp/report3/new"]').filter({ hasText: "入力する" }).first();
  await step(page, {
    chapter: 0,
    title: "スマホを開くと、ホームが出ます",
    body: "作業員の方がログインすると、この画面が出ます。今日の現場と、日報を入れるボタンが上にあります。\nボタンは、手袋をしたままでも押しやすい大きさです。\n(「今日のタスク」と「お知らせ」は、いまは見本の表示です)",
    notes: [
      [txt(page, "本日の現場"), "今日の現場。工事の名前・場所・工期の終わりが出ます"],
      [page.getByRole("navigation", { name: "メインナビゲーション" }), "下のメニュー。ホーム・日報・プロフィールを、親指で切り替えます"],
    ],
    target: toReport,
    action: "「REPORT3 入力する」を押す",
  });

  // ---------- 2. 日報を書く ----------
  await goto(page, "/sp/report3/new");
  const project = page.locator("#projectId");
  await step(page, {
    chapter: 1,
    title: "日報の画面。まず現場を選ぶ",
    body: "日報(REPORT3)を書く画面です。入れるのは、現場・作業の種類・時間の 3 つだけです。\n現場は、いま工事中の現場の一覧から選びます。",
    notes: [[txt(page, "作業日"), "作業日。今日の日付がはじめから入っています。前の日の分を出すときだけ変えます"]],
    target: project,
    action: `「現場」を押す(体験版では ${PROJECT} を選びます)`,
  });
  await project.selectOption({ label: PROJECT });
  await pause(400);

  const row1 = page.locator("fieldset").nth(0);
  const s1 = row1.locator("select");
  await step(page, {
    chapter: 1,
    title: "作業の種類を選ぶ(大分類)",
    body: "作業の種類は、大分類 → 中分類 → 小分類 の順に選びます。選べるのは会社で決めた作業だけなので、人によって書き方が変わらず、あとの集計にそのまま使えます。",
    notes: [[project, `現場が「${PROJECT}」になりました`]],
    target: s1.nth(0),
    action: "「大分類」を押す(体験版では 配管 を選びます)",
  });
  const l1 = await pickFirst(s1.nth(0), "配管");
  await step(page, {
    chapter: 1,
    title: "中分類・小分類を選ぶ",
    body: `大分類で「${l1}」を選ぶと、その中の作業だけが次の欄に出ます。一覧が短いので、迷わずに選べます。`,
    target: s1.nth(1),
    action: "「中分類」を押す(続けて小分類も選びます)",
  });
  const l2 = await pickFirst(s1.nth(1), "冷却水");
  const l3 = await pickFirst(s1.nth(2), "配管施工");
  const slider1 = row1.locator('input[type="range"]').first();
  await step(page, {
    chapter: 1,
    title: "作業時間は、つまみを動かすだけ",
    body: `作業が「${l1} → ${l2} → ${l3}」に決まりました。\n時間は、つまみを左右に動かして入れます(30 分きざみ)。数字を打つ必要はありません。`,
    notes: [[s1.nth(2), "選んだ作業。大分類から順にしぼり込まれます"]],
    target: slider1,
    action: "つまみを動かす(体験版では 8 時間にします)",
  });
  await slider1.fill("8");
  await pause(400);
  const photo = row1.getByRole("button", { name: /写真を撮る/ });
  await step(page, {
    chapter: 1,
    title: "メモと写真は、付けたいときだけ",
    body: "メモと写真は任意です。写真は、ボタンを押すとスマホのカメラが開き、撮った場所(GPS)と時刻も一緒に残ります。\n何も付けなくても、日報は出せます。",
    notes: [
      [txt(row1, "作業時間"), "作業時間が 8 時間になりました"],
      [txt(row1, /^メモ/), "伝えたいことがあるときだけ書きます"],
      [photo, "現場の写真。撮った場所と時刻も残ります"],
    ],
    focus: photo,
  });
  const addRow = page.getByRole("button", { name: /もう1行追加/ });
  await step(page, {
    chapter: 1,
    title: "1 日に 2 つの作業をしたとき",
    body: "同じ日に別の作業もしたときは、「もう1行追加」で行を足します。作業ごとに時間を分けて入れられます。",
    target: addRow,
    action: "「もう1行追加」を押す",
  });
  await addRow.click();
  await pause(400);
  const row2 = page.locator("fieldset").nth(1);
  const s2 = row2.locator("select");
  const m1 = await pickFirst(s2.nth(0), "保温");
  const m2 = await pickFirst(s2.nth(1));
  const m3 = await pickFirst(s2.nth(2));
  const slider2 = row2.locator('input[type="range"]').first();
  await slider2.fill("1.5");
  await pause(400);
  await step(page, {
    chapter: 1,
    title: "2 つめの作業も、同じように選ぶ",
    body: `2 行目に「${m1} → ${m2} → ${m3}」を 1.5 時間で入れました。入れ方は 1 行目と同じです。\n間違えて足した行は、行の右上から消せます。`,
    notes: [
      [s2.nth(0), "2 つめの作業の種類"],
      [txt(row2, "作業時間"), "2 つめの作業の時間(1.5 時間)"],
    ],
    focus: slider2,
  });

  // ---------- 3. 提出する ----------
  const submit = page.getByRole("button", { name: "提出する" });
  await step(page, {
    chapter: 2,
    title: "合計を確かめて「提出する」",
    body: "下に、その日の作業時間の合計が出ます。8 時間を超えた日は、現場リーダーの承認が要ることが、出す前に分かります。",
    notes: [[txt(page, /^合計/), "その日の合計(8 + 1.5 = 9.5 時間)と、8 時間を超えたときのお知らせ"]],
    target: submit,
    action: "「提出する」を押す",
  });
  await submit.click();
  await page.waitForURL(/\/sp\/report3\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await txt(page, "日報を提出しました").waitFor();
  await pause(400);
  await step(page, {
    chapter: 2,
    title: "提出できました",
    body: "出した日報の内容が、そのまま出ます。この時点で、事務所のパソコンにも届いています。紙の日報を集めて打ち直す手間はありません。\n9.5 時間で 8 時間を超えているので、「要承認」になりました。",
    notes: [
      [txt(page, "日報を提出しました"), "提出できたことのお知らせ"],
      [txt(page, "要承認"), "いまの状態。8 時間以内なら「提出済」になります"],
      [txt(page, "現場", ).first(), "出した内容(作業日・現場・作業員・作業の行)"],
    ],
  });

  // ---------- 4. リーダーが承認 ----------
  await signIn(page, "リーダー");
  await goto(page, "/sp/home");
  const approvalsTab = page.getByRole("navigation", { name: "メインナビゲーション" }).getByRole("link", { name: "承認" });
  await step(page, {
    chapter: 3,
    title: "現場リーダーのスマホには「承認」がある",
    body: "ここからは、現場リーダーの方のスマホです。下のメニューに「承認」が増えています(作業員の方のスマホには出ません)。\n8 時間を超えた日報は、ここで確かめます。",
    notes: [[approvalsTab, "現場リーダー・事務・管理者にだけ出るメニュー"]],
    target: approvalsTab,
    action: "下のメニューの「承認」を押す",
  });
  await goto(page, "/sp/approvals");
  const card = page.locator("li").filter({ hasText: WORKER }).first();
  const detail = card.getByRole("link", { name: "詳細" });
  await step(page, {
    chapter: 3,
    title: "承認待ちの日報が並ぶ",
    body: `いま ${WORKER} さんが出した日報が、承認待ちに入っています。この一覧からそのまま承認・差戻しもできますが、まず中身を見てみます。`,
    notes: [[card, `いまスマホから出した、${WORKER} さんの日報`]],
    target: detail,
    action: `${WORKER} さんの「詳細」を押す`,
  });
  await detail.click();
  await page.waitForURL(/\/sp\/report3\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  const approve = page.getByRole("button", { name: /承認する/ }).first();
  await step(page, {
    chapter: 3,
    title: "中身を見て「承認する」",
    body: "作業の行と時間を確かめて、問題がなければ承認します。おかしいときは「差戻し」で、理由を付けて作業員に戻せます。電話で確かめ合う手間が減ります。",
    notes: [[txt(page, /^合計/).first(), "この日の合計時間"]],
    target: approve,
    action: "「承認する」を押す",
  });
  await approve.click();
  await txt(page, "承認済").first().waitFor({ timeout: 30_000 });
  await pause(500);
  await step(page, {
    chapter: 3,
    title: "承認されました",
    body: "状態が「承認済」になり、下に承認した日時が出ます。だれが承認したかも、記録に残ります。\nこの 9.5 時間は、多賀城工場の労務費として、事務所の「施工中の予実」にそのまま入ります。",
    notes: [[txt(page, "承認済").first(), "いまの状態"]],
  });
}

// ====================== 実行 ======================
const RENDER_ONLY = process.argv.includes("--render-only");
const DATA_FILE = join(OUT, "tutorial-sp-data.json");
mkdirSync(OUT, { recursive: true });

let data;
if (RENDER_ONLY) {
  data = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  data.meta = META; // 文面だけ直したときは、ここの内容で上書きする
} else {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await context.addInitScript(PREP);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  try {
    await run(page);
  } catch (e) {
    await page.screenshot({ path: join(OUT, "tutorial-sp-failed.png") }).catch(() => {});
    console.error("止まりました:", e.message);
    process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
  }
  data = { chapters: CHAPTERS, steps, meta: META, view: VIEW, builtAt: new Date().toISOString() };
  if (!process.exitCode) writeFileSync(DATA_FILE, JSON.stringify(data));
}
if (!process.exitCode) {
  const template = readFileSync(join(ROOT, "tools/demo/tutorial-viewer.html"), "utf8");
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const to = join(OUT, "sakura-os-taiken-sp.html");
  writeFileSync(to, template.replace("/*__TUTORIAL_DATA__*/null", () => json));
  console.log(`体験版(スマホ): ${to}(${data.steps.length} 手順)`);
}
