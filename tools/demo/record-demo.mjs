/**
 * デモ動画を、台本(docs/demo/DEMO-PLAN.md の 9 シーン)どおりに自動で操作して録画する。
 *
 *   node tools/demo/record-demo.mjs --warm      … 画面を一通り開くだけ(開発サーバーの初回のコンパイルを済ませる。データは変えない)
 *   node tools/demo/record-demo.mjs             … 録画する(データが変わる。撮り直す前に demo-reset-after-recording.sql を流す)
 *
 * 前提: 開発サーバーが http://localhost:3111 で動いている / テスト用クイックログインが使える /
 *       デモデータが入っている(基準日 = 撮影日の週)/ Playwright の ffmpeg が入っている(npx playwright-core install ffmpeg)
 * 出力: tools/demo/out/sakura-demo-<日時>.webm(1280×720・音声なし)
 *
 * ブラウザは PC の Edge を使う(Playwright のブラウザはダウンロードしない)。
 * 画面には、字幕(下)と、マウスの位置・クリックが見える印を出す(録画にはマウスが映らないため)。
 */
import { mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:3111";
const WARM = process.argv.includes("--warm");
const OUT = join(ROOT, "tools/demo/out");
const SIZE = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 680 };
/** 基準日(デモデータと同じ)。手配表の週・見積の工期に使う */
const BASE_DATE = process.env.DEMO_BASE_DATE ?? "2026-12-07";
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 字幕とマウスの印(ページを開くたびに入る) */
const OVERLAY = () => {
  const install = () => {
    if (document.getElementById("__demo_cap")) return;
    const style = document.createElement("style");
    style.textContent = `
      #__demo_cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;max-width:88%;
        padding:12px 22px;border-radius:12px;background:rgba(16,24,40,.88);color:#fff;font:700 20px/1.5 "Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif;
        letter-spacing:.02em;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.25);transition:opacity .25s;pointer-events:none}
      #__demo_cap small{display:block;font-weight:500;font-size:14px;opacity:.85;margin-top:2px}
      #__demo_cur{position:fixed;z-index:2147483647;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
        background:rgba(234,88,12,.35);border:2px solid rgba(234,88,12,.95);pointer-events:none;transition:transform .12s}
      #__demo_cur.down{transform:scale(.7);background:rgba(234,88,12,.6)}
      nextjs-portal{display:none!important}`;
    document.documentElement.appendChild(style);
    const cap = document.createElement("div");
    cap.id = "__demo_cap";
    cap.style.opacity = "0";
    document.documentElement.appendChild(cap);
    const cur = document.createElement("div");
    cur.id = "__demo_cur";
    cur.style.left = "-40px";
    cur.style.top = "-40px";
    document.documentElement.appendChild(cur);
    addEventListener("mousemove", (e) => { cur.style.left = `${e.clientX}px`; cur.style.top = `${e.clientY}px`; }, true);
    addEventListener("mousedown", () => cur.classList.add("down"), true);
    addEventListener("mouseup", () => cur.classList.remove("down"), true);
  };
  window.__demoCaption = (title, sub) => {
    install();
    const cap = document.getElementById("__demo_cap");
    if (!title) { cap.style.opacity = "0"; return; }
    cap.innerHTML = "";
    cap.append(document.createTextNode(title));
    if (sub) { const s = document.createElement("small"); s.textContent = sub; cap.append(s); }
    cap.style.opacity = "1";
  };
  // 手配表の「使い方」案内は、初めて開いたときに自動で出る。動画では出さない(見た人は「? 使い方」から開ける)
  try { localStorage.setItem("sakura-os:schedule-board-howto:v1", "1"); } catch {}
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", install);
  else install();
};

const sleep = (ms) => new Promise((r) => setTimeout(r, WARM ? Math.min(ms, 50) : ms));

/** 字幕を出して待つ */
async function say(page, title, sub, ms = 2600) {
  await page.evaluate(([t, s]) => window.__demoCaption?.(t, s), [title, sub ?? ""]).catch(() => {});
  await sleep(ms);
}

/** マウスを動かしてからクリック(録画で動きが分かるように) */
async function click(page, locator, pause = 500) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: WARM ? 1 : 18 });
  await sleep(250);
  await locator.click();
  await sleep(pause);
}

async function typeInto(page, locator, text) {
  await click(page, locator, 150);
  // 数字の欄は空にすると 0 に戻るので、全体を選んでから上書きで打つ(「035」にならないように)
  await locator.press("Control+a");
  await locator.pressSequentially(text, { delay: WARM ? 0 : 45 });
  await sleep(250);
}

async function goto(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await sleep(400);
}

/**
 * ログインは録画しない別のタブで行う(ログイン画面はテスト用のボタンとパスワードの表示があり、動画に映さないため)。
 * Cookie は同じ context で共有されるので、録画中のタブはそのあと開いた画面からログイン後になる。
 */
async function signIn(page, label) {
  const context = page.context();
  await context.clearCookies();
  const tab = await context.newPage();
  try {
    await tab.goto(`${BASE}/sign-in`, { waitUntil: "networkidle" });
    await tab.getByRole("button", { name: new RegExp(label) }).first().click();
    await tab.waitForURL(/\/(pc|sp)\//, { timeout: 60_000 });
    await tab.waitForLoadState("networkidle");
  } finally {
    await tab.close();
    await tab.video()?.delete().catch(() => {}); // ログイン用のタブの録画は要らない
  }
}

/** ラベルの文字で入力欄を探す(ラベルに「(必須)」などが付いていても見つかるように) */
const field = (page, text, tag = "input") => page.locator("label", { hasText: text }).first().locator(tag).first();

// ====================== シーン ======================

async function sceneHome(page) {
  await goto(page, "/pc/home");
  await say(page, "SAKURA OS — さくら株式会社のための業務管理システム", "見積・契約・手配・日報を、ひとつの画面で", 3800);
  await say(page, "朝いちばんに、今日やることが 1 画面で分かります", "承認待ちの日報・今日と明日の手配・案件の状況");
  await page.mouse.wheel(0, 500);
  await sleep(1500);
}

async function sceneCostImport(page) {
  await goto(page, "/pc/cost-items");
  await say(page, "① 原価表:仕入先の単価表を、CSV のまま取り込めます");
  if (WARM) return;
  await page.locator('input[type="file"][aria-label="原価表の CSV ファイル"]').setInputFiles(join(ROOT, "public/samples/genka-sample.csv"));
  await page.getByText("取り込み内容の確認").waitFor();
  await sleep(600);
  await page.getByText("取り込み内容の確認").scrollIntoViewIfNeeded();
  await say(page, "取り込む前に、新しい材料と「単価が変わる材料」を確認できます", "値上がりした材料が一目で分かる", 3400);
  await click(page, page.getByRole("button", { name: "この内容で原価表を更新する" }), 1500);
  await say(page, "原価表が更新されました。前の単価も残ります", undefined, 2600);
}

async function sceneEstimate(page) {
  await goto(page, "/pc/estimates/new");
  await say(page, "② 見積作成:原価表から材料を選ぶと、原価と見積単価が入ります");
  await field(page, "お客様", "select").selectOption({ label: "有限会社 長町ハウス" });
  await typeInto(page, field(page, "工事名"), "長町 共同住宅 給排水設備改修工事");
  await typeInto(page, field(page, "工事場所"), "仙台市太白区長町 5丁目");
  await field(page, "着工予定").fill(addDays(BASE_DATE, 14));
  await field(page, "完工予定").fill(addDays(BASE_DATE, 25));
  await sleep(500);

  const materials = [
    ["硬質塩ビ管 VP 20A×4m", "18"],
    ["硬質塩ビ管 VP 50A×4m", "8"],
    ["DV継手 90°エルボ 100A", "10"],
    ["ボールバルブ 20A", "6"],
    ["キッチン混合水栓 シングルレバー 壁付", "2"],
  ];
  for (const [i, [label, qty]] of materials.entries()) {
    const sel = page.getByLabel(`材料 ${i + 1} 行目の材料`);
    if ((await sel.count()) === 0) await click(page, page.getByRole("button", { name: "材料を追加" }), 300);
    await sel.scrollIntoViewIfNeeded();
    await sel.selectOption({ label });
    await sleep(300);
    await typeInto(page, page.getByLabel(`材料 ${i + 1} 行目の数量`), qty);
  }
  await typeInto(page, page.getByLabel("人工 1 行目の人工数"), "14");
  await say(page, "右の枠に、原価・粗利・粗利率がその場で出ます", "目標の粗利率に届かないときは、あといくら必要かも分かる", 3600);
  await typeInto(page, page.getByLabel("上乗せ率を一括で"), "35");
  await click(page, page.getByRole("button", { name: "全行に適用" }), 800);
  await say(page, "上乗せ率を変えると、見積金額と粗利がすぐ変わります", undefined, 3000);
  if (WARM) return;
  await click(page, page.getByRole("button", { name: "見積を保存する" }), 500);
  await page.waitForURL(/\/pc\/estimates\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await say(page, "保存すると、見積番号が自動で付きます", undefined, 2200);
}

async function sceneDocument(page) {
  if (WARM) return;
  await click(page, page.getByRole("link", { name: /見積書を見る/ }), 500);
  await page.waitForURL(/\/document/);
  await page.waitForLoadState("networkidle");
  await say(page, "③ 見積書:お客様に出す形が、そのまま出来上がります", "会社の住所・印鑑も入る。PDF でも出せる", 3400);
  await page.mouse.wheel(0, 400);
  await sleep(1200);
  await click(page, page.getByRole("link", { name: "社内用(原価・粗利も表示)" }), 500);
  await page.waitForLoadState("networkidle");
  await say(page, "同じ見積から、社内用(原価・粗利つき)も出せます", "お客様向けには原価は出ない", 3400);
  await page.mouse.wheel(0, -400);
  await sleep(500);
}

async function sceneContract(page) {
  if (WARM) return;
  await click(page, page.getByRole("link", { name: /契約書を作る/ }), 500);
  await page.waitForURL(/\/contract/);
  await page.waitForLoadState("networkidle");
  await say(page, "④ 契約書:見積の金額・工事名・工期が、そのまま入ります", "収入印紙の目安も自動で", 3400);
  await page.getByLabel("支払条件").selectOption({ label: "着手時30%・完成時70%" });
  await sleep(1200);
  await click(page, page.getByRole("button", { name: "契約を記録して受注にする" }), 1800);
  await say(page, "契約を記録すると「受注」になり、案件が自動でできます", "見積から案件・工事へ、入力し直しは要らない", 3600);
}

async function sceneProjects(page) {
  await goto(page, "/pc/projects");
  await say(page, "⑤ 案件一覧:すべての工事の状況が一覧に", "見積中・工事中・完了。請負金額と担当も", 4000);
}

async function sceneSchedule(page) {
  await goto(page, `/pc/schedules?week=${BASE_DATE}`);
  await say(page, "⑥ 手配表:どの現場に、誰が、何人行くか", "クラフトバンクの社員がそのまま並ぶ", 3600);
  await say(page, "人が足りない日は赤く出ます", `${md(addDays(BASE_DATE, 1))} の多賀城は 3 人必要なのに 2 人`, 3600);
  const open = page.getByRole("button", { name: `${md(addDays(BASE_DATE, 1))} の人員割当を開く` });
  if (await open.count()) {
    await click(page, open.first(), 1500);
    await page.waitForLoadState("networkidle");
    await say(page, "日ごとの人員割当で、空いている人を現場に入れられます", undefined, 3600);
  }
}

async function scenePhone(page) {
  await signIn(page, "作業員");
  // 同じ画面の中にスマホの枠を出して、その中で日報を入力する(同じ録画に入れるため)
  await page.route(`${BASE}/__demo-phone`, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;gap:48px;background:#eef2f6;font-family:'Yu Gothic UI',sans-serif">
        <div style="max-width:360px;color:#1f2937"><div style="font-size:15px;color:#64748b;margin-bottom:8px">現場の作業員のスマホ</div>
        <div style="font-size:28px;font-weight:800;line-height:1.4">現場からは<br>スマホで日報を 1 回入れるだけ</div></div>
        <div style="width:${PHONE.width}px;height:${PHONE.height}px;border:12px solid #111827;border-radius:36px;overflow:hidden;background:#fff;box-shadow:0 20px 40px rgba(0,0,0,.25)">
        <iframe id="phone" src="${BASE}/sp/report3/new" style="width:100%;height:100%;border:0"></iframe></div></body></html>`,
    }),
  );
  await goto(page, "/__demo-phone");
  const phone = page.frameLocator("#phone");
  await phone.locator("#projectId").waitFor();
  await say(page, "⑦ 現場の作業員は、スマホで日報(REPORT3)を入れるだけ", "現場・作業の種類・時間を選んで送るだけ", 3200);
  if (WARM) return;
  await phone.locator("#projectId").selectOption({ label: "多賀城工場 プロセス配管工事" });
  await sleep(600);
  const selects = phone.locator("fieldset select");
  await selects.nth(0).selectOption("配管");
  await sleep(400);
  await selects.nth(1).selectOption("冷却水");
  await sleep(400);
  await selects.nth(2).selectOption("配管施工");
  await sleep(600);
  // 9.5 時間(8 時間を超えるので、事務所の承認待ちに出る)
  await phone.locator('fieldset input[type="range"]').first().fill("9.5");
  await sleep(800);
  await phone.getByRole("button", { name: "提出する" }).click();
  await page.waitForFunction(() => !document.querySelector("#phone")?.contentWindow?.location.pathname.includes("/report3/new"), null, { timeout: 30_000 });
  // 提出後に開くスマホのホームは、まだ固定の見本の画面なので映さず、「提出しました」を出す
  await page.evaluate(() => {
    const frame = document.querySelector("#phone");
    const done = document.createElement("div");
    done.style.cssText = "height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#f8fafc;font-family:'Yu Gothic UI',sans-serif;color:#0f172a";
    done.innerHTML = `<div style="width:64px;height:64px;border-radius:50%;background:#dcfce7;display:flex;align-items:center;justify-content:center">
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#15803d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
      <div style="font-size:20px;font-weight:800">日報を提出しました</div>
      <div style="font-size:14px;color:#475569">多賀城工場 プロセス配管工事・9.5 時間</div>`;
    frame.replaceWith(done);
  });
  await say(page, "送った日報は、すぐ事務所に届きます", "8 時間を超えた日は、承認待ちとして事務所へ", 3000);
}

async function sceneOffice(page) {
  await signIn(page, "事務");
  await goto(page, "/pc/approvals");
  await say(page, "⑧ 事務所では、届いた日報をその場で確認・承認", "残業のある日報は承認待ちに", 3600);
  await goto(page, "/pc/home");
  await say(page, "見積 → 契約 → 手配 → 日報 が、ひとつにつながります", "次は 追客管理・工事と入金 の画面を作ります", 4200);
  await say(page, "SAKURA OS", "さくら株式会社 × 株式会社AIscratch", 3000);
  await say(page, "");
}

// ====================== 実行 ======================
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
  viewport: SIZE,
  deviceScaleFactor: 1,
  locale: "ja-JP",
  timezoneId: "Asia/Tokyo",
  ...(WARM ? {} : { recordVideo: { dir: OUT, size: SIZE } }),
});
await context.addInitScript(OVERLAY);
const page = await context.newPage();
page.setDefaultTimeout(60_000);

const scenes = [sceneHome, sceneCostImport, sceneEstimate, sceneDocument, sceneContract, sceneProjects, sceneSchedule, scenePhone, sceneOffice];
let failed = null;
try {
  await signIn(page, "事務");
  for (const scene of scenes) {
    const t0 = Date.now();
    await scene(page);
    console.log(`${scene.name}: ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  }
} catch (e) {
  failed = e;
  await page.screenshot({ path: join(OUT, "failed.png") }).catch(() => {});
  console.error("止まりました:", e.message);
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const to = join(OUT, `sakura-demo-${stamp}${failed ? "-failed" : ""}.webm`);
    renameSync(await video.path(), to);
    console.log("動画:", to);
  }
}
if (failed) process.exit(1);
