/**
 * 提案資料(PDF)を作る: 「工事ごとのもうけが、工事の途中で見えるようになります」(さくら株式会社様あて)。
 *
 *   node tools/demo/build-proposal.mjs                 … 本物の画面を撮って、PDF を作る(データは変えない。見るだけ)
 *   node tools/demo/build-proposal.mjs --render-only   … 前回の写真で PDF だけ作り直す(文面を直したとき用)
 *
 * 作り方の決まり(2026-12-08 畠中様「わかりづらかった。もっとわかりやすく」を受けて作り直し):
 * - 1 ページに言うことは 1 つ。見出しは「何ができるか」を文で書く
 * - ふだんの言葉で書く(粗利 = もうけ、実行予算 = この工事で使うお金の計画)。専門の言葉は、初めて出る所で言い換える
 * - 画面は、全体を小さく載せず、見てほしい所だけを大きく切り出す。写真の上に番号を打ち、横の説明と対応させる
 * - 数字の動きは、画面の写真ではなく図(棒)で見せる
 * - 画面の写真は、デモの案件(架空)だけ。左のメニューは写さない。お名前は写してよい(2026-12-08 畠中様「先方の担当者しか見ないから」。PDF はリポジトリに入れない)
 * - 予実の話(1〜12 ページ)のあとに、メニューの項目をひととおり説明する(同日 畠中様「スケジュールとか他のメニューの説明も無い」)
 * - 出力: tools/demo/out/sakura-os-yojitsu-teian.pdf(と、同じ内容の .html)。リポジトリには入れない
 * - 前提は build-tutorial.mjs と同じ(開発サーバー・クイックログイン・デモデータ。demo-completed-project.sql まで流してあること)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, OUT, PREP, signIn } from "./demo-lib.mjs";

const RENDER_ONLY = process.argv.includes("--render-only");
const SHOTS = join(OUT, "proposal-shots");
const META = join(SHOTS, "meta.json");
const P_ACTIVE = "de000000-0000-4000-8002-000000000005"; // 多賀城工場 プロセス配管工事(工事中)
const P_DONE = "de000000-0000-4000-8002-000000000002"; // 杜の子保育園 給水管更新工事(完工)
const E_DONE = "de000000-0000-4000-8003-000000000002"; // その見積

// 縦に長い画面にして、スクロールなしで切り出す
const VIEW = { width: 1230, height: 2400 };
const SIDEBAR = 192; // 左のメニューの幅

/**
 * 撮る所。
 *   region: 切り出す範囲を決める目印(これらを全部含む四角 + pad)
 *   wide:   横は、画面の本文の幅いっぱいにする(表や、横に並んだ数字の箱)
 *   marks:  写真の上に番号を打つ所(順に 1, 2, 3…)
 */
const t = (page, text) => page.getByText(text).first();
const SCREENS = [
  {
    name: "estimate",
    path: `/pc/estimates/${E_DONE}`,
    width: 1400, // 狭いと、粗利の欄が明細の下に回ってしまう
    pad: 22,
    region: (p) => [t(p, "この見積で受注すると"), t(p, "税込合計"), t(p, /原価に平均/)],
    marks: (p) => [t(p, "粗利(利益額)"), t(p, "目標粗利率"), t(p, "この見積で受注すると").locator("xpath=ancestor::*[.//table][1]").getByText("見積額").first()],
  },
  {
    name: "budget",
    path: `/pc/projects/${P_DONE}/budget`,
    wide: true,
    pad: 14,
    region: (p) => [t(p, "受注金額(税抜)"), t(p, "配管工(手元)")],
    marks: (p) => [t(p, "見積時と実行予算の比較"), [t(p, /段取りを見直して/), "above"], t(p, "予算上の粗利")],
  },
  {
    name: "actuals",
    path: `/pc/projects/${P_ACTIVE}/actuals`,
    wide: true,
    pad: 6,
    region: (p) => [t(p, "費目ごとの予実と、完成時の予想"), t(p, "予算の残りを入れる"), p.getByRole("row", { name: /^原価合計/ }).first()],
    marks: (p) => [[p.getByRole("columnheader", { name: "発生済み" }).getByText("発生済み"), "above"], [p.getByRole("columnheader", { name: "残りの見込み" }).getByText("残りの見込み"), "above"], [p.getByRole("columnheader", { name: "予算との差" }).getByText("予算との差"), "above"]],
  },
  {
    name: "changes",
    path: `/pc/projects/${P_ACTIVE}/changes`,
    wide: true,
    pad: 7,
    region: (p) => [t(p, /^合意済みの追加請求/).locator("xpath=ancestor::dl[1]"), p.getByRole("row", { name: /^合計/ }).first()],
    marks: (p) => [[p.getByRole("columnheader", { name: "追加原価" }).getByText("追加原価"), "above"], [p.getByRole("cell").getByText("未定", { exact: true }).first(), "right"], t(p, /^合意済みの追加請求/)],
  },
  {
    name: "completion",
    path: `/pc/projects/${P_DONE}/completion`,
    wide: true,
    pad: 14,
    region: (p) => [p.locator("dl").first(), t(p, /粗利率 = 粗利 ÷ 売上/)],
    marks: (p) => [p.locator("#margin-flow-title"), t(p, /前の段階から [−-]3\.9/), t(p, "実績粗利率")],
  },
  {
    name: "gap",
    path: `/pc/projects/${P_DONE}/completion`,
    wide: true,
    pad: 14,
    region: (p) => [p.locator("#gap-title"), t(p, /既設管の撤去に手間がかかり/)],
    marks: (p) => [p.locator("#gap-title"), p.getByRole("heading", { name: "振り返りのメモ" })],
  },
  // ---- ここから、メニューごとの画面
  {
    name: "home",
    path: "/pc/home",
    wide: true,
    pad: 16,
    region: (p) => [t(p, "本日の日報の入力率"), t(p, "日報の承認待ちを確認する"), t(p, /手配 3\/3名/)],
    marks: (p) => [t(p, "本日の日報の入力率"), t(p, "今日のやること"), t(p, "本日の稼働現場")],
  },
  {
    name: "schWeek",
    path: "/pc/schedules",
    pad: 14,
    region: (p) => [schTable(p, "チーム / 案件・現場"), t(p, "競合あり")],
    marks: (p) => [t(p, "割当済 / 必要人数"), [t(p, "2/3"), "right"], schTable(p, "チーム / 案件・現場").getByText("仙台工場 冷却水配管更新工事").first()],
  },
  {
    name: "schDay",
    path: "/pc/schedules?view=day",
    wide: true,
    pad: 30,
    extraBottom: 44,
    region: (p) => [t(p, /のやること/), t(p, "空き")],
    marks: (p) => [t(p, /のやること/), [p.getByRole("button", { name: /を入れる/ }).first(), "above"], t(p, "空き")],
  },
  {
    name: "schBoard",
    path: "/pc/schedules?view=whiteboard",
    pad: 12,
    region: (p) => [t(p, /空いている枠を押すと/), p.getByRole("row").nth(9)],
    marks: (p) => [p.getByText("メンバー", { exact: true }).first(), p.getByText("空き", { exact: true }).first(), schTable(p, "メンバー").getByText(/仙台工場/).first()],
  },
  {
    name: "projects",
    path: "/pc/projects",
    wide: true,
    pad: 14,
    extraBottom: -10,
    region: (p) => [t(p, "工事中の請負金額(税抜)"), t(p, /見積期限を過ぎたもの/), p.getByRole("row").nth(6)],
    marks: (p) => [t(p, /見積期限を過ぎたもの/), [p.getByRole("columnheader", { name: "ステータス" }).first(), "above"], p.getByRole("columnheader", { name: "想定人工" }).getByText("想定人工").first()],
  },
  {
    name: "estDoc",
    path: `/pc/estimates/${E_DONE}/document`,
    wide: true,
    pad: 16,
    extraBottom: -8,
    region: (p) => [t(p, "PDF(お客様向け)"), t(p, "印鑑と印字の設定"), t(p, "御見積金額(税込)")],
    marks: (p) => [t(p, "PDF(お客様向け)"), [t(p, "契約書を見る"), "above"], t(p, "印鑑と印字の設定")],
  },
  {
    name: "cost",
    path: "/pc/cost",
    wide: true,
    pad: 14,
    region: (p) => [t(p, "売上(累計)"), t(p, "利益率 Top 5"), t(p, "案件別 売上・原価・利益")],
    extraBottom: -62,
    marks: (p) => [t(p, "売上(累計)"), t(p, "売上・原価・利益(月次)"), t(p, "利益率 Top 5")],
  },
  {
    name: "spReport",
    as: "作業員",
    path: "/sp/report3/new",
    width: 390,
    pad: 14,
    extraBottom: 28,
    region: (p) => [t(p, "作業日報を書く"), t(p, "作業時間")],
    marks: (p) => [p.getByText("現場", { exact: true }).first(), t(p, "大分類"), t(p, "作業時間")],
  },
];

/** スケジュールの表(見出しの文字から、その表を探す) */
function schTable(p, headText) {
  return p.getByText(headText, { exact: true }).first().locator("xpath=ancestor::table[1]");
}

async function capture() {
  mkdirSync(SHOTS, { recursive: true });
  const meta = {};
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await context.addInitScript(PREP);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  try {
    let role = null;
    for (const s of SCREENS) {
      if ((s.as ?? "事務") !== role) {
        role = s.as ?? "事務";
        await signIn(page, role);
      }
      const vw = s.width ?? VIEW.width;
      await page.setViewportSize({ width: vw, height: VIEW.height });
      await page.goto(`${BASE}${s.path}`, { waitUntil: "networkidle" });
      await page.evaluate(() => scrollTo(0, 0));
      await page.mouse.move(-10, -10);
      await page.waitForTimeout(500);

      const boxes = [];
      for (const [i, loc] of s.region(page).entries()) {
        const b = await loc.boundingBox({ timeout: 8000 }).catch(() => null);
        if (!b) throw new Error(`${s.name}: 切り出す目印 ${i + 1} が見つかりません`);
        boxes.push(b);
      }
      let x0 = Math.min(...boxes.map((b) => b.x));
      let x1 = Math.max(...boxes.map((b) => b.x + b.width));
      const y0 = Math.min(...boxes.map((b) => b.y)) - s.pad;
      const y1 = Math.max(...boxes.map((b) => b.y + b.height)) + s.pad + (s.extraBottom ?? 0);
      if (s.wide) {
        // 本文の幅いっぱい(左のメニューは除く。右の余白は、左と同じだけ取る)
        const gutter = Math.max(0, x0 - SIDEBAR);
        x1 = vw - gutter;
      }
      const clip = { x: Math.max(0, x0 - s.pad), y: Math.max(0, y0), width: x1 - x0 + s.pad * 2, height: y1 - y0 };
      const marks = [];
      for (const [i, m] of s.marks(page).entries()) {
        const [loc, at] = Array.isArray(m) ? m : [m, "left"];
        const b = await loc.boundingBox({ timeout: 8000 }).catch(() => null);
        if (!b) throw new Error(`${s.name}: 番号 ${i + 1} を打つ所が見つかりません`);
        const yy = at === "above" ? b.y : b.y + b.height / 2;
        const bx = at === "right" ? b.x + b.width + 42 : b.x;
        marks.push({ x: (bx - clip.x) / clip.width, y: (yy - clip.y) / clip.height, at });
      }
      await page.screenshot({ path: join(SHOTS, `${s.name}.png`), clip });
      meta[s.name] = { w: Math.round(clip.width), h: Math.round(clip.height), marks };
      console.log(`撮りました: ${s.name}(${meta[s.name].w} × ${meta[s.name].h})`);
    }
    writeFileSync(META, JSON.stringify(meta, null, 1));
  } finally {
    await context.close();
    await browser.close();
  }
}

// ====================== 部品 ======================

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const yen = (n) => `${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("ja-JP")} 円`;
const img = (name) => `data:image/png;base64,${readFileSync(join(SHOTS, `${name}.png`)).toString("base64")}`;
const FOOT_NOTE = "画面と数字は、すべて架空のデモ用の工事のものです。";
const STAGES = ["見積", "受注", "施工中", "完工"];

let pageNo = 0;
function frame(body, { plain = false, stage = null } = {}) {
  pageNo += 1;
  const steps =
    stage === null
      ? ""
      : `<ol class="crumbs" aria-label="いまの場面">${STAGES.map((s, i) => `<li class="${i === stage ? "now" : ""}">${i + 1}　${s}</li>`).join("")}</ol>`;
  return `<section class="slide${plain ? " plain" : ""}">${steps}${body}${
    plain ? "" : `<footer><span>SAKURA OS のご紹介</span><span>${FOOT_NOTE}</span><span>${pageNo}</span></footer>`
  }</section>`;
}
const head = (kicker, title, lead) =>
  `<header><p class="kicker">${esc(kicker)}</p><h2>${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}</header>`;

/** 画面の写真(見てほしい所だけ)+ 番号つきの説明 */
function shotSlide({ meta, stage, kicker, title, lead, shot, points, caption, tip, maxHeight }) {
  const m = meta[shot];
  const wide = m.w / m.h > 1.3;
  const pins = m.marks
    .slice(0, points.length)
    .map((k, i) => `<b class="pin ${k.at ?? "left"}" style="left:${(k.x * 100).toFixed(2)}%;top:${(k.y * 100).toFixed(2)}%">${i + 1}</b>`)
    .join("");
  const list = `<ol class="points ${wide ? "row" : "col"}">${points
    .map(([h, d], i) => `<li><b class="num">${i + 1}</b><div><h3>${esc(h)}</h3><p>${esc(d)}</p></div></li>`)
    .join("")}</ol>`;
  // 写真は、枠に収まる大きさで、できるだけ大きく
  const maxW = wide ? 1180 : 600;
  const maxH = maxHeight ?? (wide ? 384 : 452);
  const k = Math.min(maxW / m.w, maxH / m.h);
  const fig = `<figure class="shot" style="width:${Math.round(m.w * k)}px"><div class="shot-in"><img src="${img(shot)}" alt="">${pins}</div>${
    caption ? `<figcaption>${esc(caption)}</figcaption>` : ""
  }</figure>`;
  return frame(`${head(kicker, title, lead)}<div class="${wide ? "stack" : "side"}">${fig}${list}</div>${tip && !wide ? `<p class="foot-msg">${esc(tip)}</p>` : ""}`, { stage });
}

// ====================== 文面 ======================

function slides(meta) {
  pageNo = 0;
  const out = [];

  // 1. 表紙
  out.push(
    frame(
      `<div class="cover">
         <p class="to">さくら株式会社 御中</p>
         <p class="what">SAKURA OS のご紹介　工事ごとの原価と粗利の管理(予実原価管理)と、各メニュー</p>
         <h1>工事ごとの「もうけ」が、<br>工事の途中で見えるようになります</h1>
         <p class="lead">見積のときから、工事が終わるまで。<br>1 つの工事の原価と粗利を、同じ画面の流れで追いかけられます。</p>
         <p class="from">2026 年 12 月　株式会社 AIscratch</p>
       </div>`,
      { plain: true },
    ),
  );

  // 2. 何が変わるか
  const change = [
    ["工事が終わって請求書がそろうまで、もうかったかどうか分からない", "工事の途中で、「このままいくと、いくら残るか」が分かる"],
    ["追加工事の金額が決まらないまま進み、請求がもれることがある", "追加でかかるお金と、もらうお金を並べて残す。決まっていない行は赤く残る"],
    ["見積が合っていたのか、あとから確かめる材料がない", "見積のときと実際を並べて、どこでズレたかを数字で振り返れる"],
  ];
  out.push(
    frame(
      `${head("この資料でお伝えすること", "いただいたご要望に、3 つの形でお応えします", "「工事ごとの原価と粗利を、見積から完工まで追いたい」というご要望をもとに作りました。")}
       <div class="change">
         <div class="change-head"><span>よくあるお困りごと</span><i></i><span>SAKURA OS では</span></div>
         ${change
           .map(
             ([a, b], i) =>
               `<div class="change-row"><div class="before"><b>${i + 1}</b><p>${esc(a)}</p></div><i class="arrow">→</i><div class="after"><p>${esc(b)}</p></div></div>`,
           )
           .join("")}
       </div>
       <p class="foot-msg">現場の入力は増えません。いつもの日報と、仕入先からの請求書・領収書の登録だけで、原価が自動で集まります。</p>`,
    ),
  );

  // 3. 全体の流れ
  const flow = [
    ["見積", "いくらで出せば、<br>いくら残る?", "材料・人工・経費を積み上げると、原価と粗利がその場で出ます。"],
    ["受注", "この工事は、<br>いくらで仕上げる?", "見積をもとに、工事で使うお金の計画(実行予算)を決めます。"],
    ["施工中", "このままいくと、<br>いくら残りそう?", "使ったお金は自動で集まります。残りの見込みを足すと、完成時の粗利が分かります。"],
    ["完工", "結局いくら残った?<br>どこでズレた?", "見積・予算・途中の見込み・実績を並べて、振り返ります。"],
  ];
  out.push(
    frame(
      `${head("全体の流れ", "1 つの工事を、4 つの場面で追いかけます", "場面ごとに、知りたいことが変わります。SAKURA OS は、それぞれの問いに 1 つの画面で答えます。")}
       <div class="flow">${flow
         .map(
           ([s, q, d], i) =>
             `<div class="flow-card"><span class="flow-no">${i + 1}</span><h3>${s}</h3><p class="q">${q}</p><p class="d">${esc(d)}</p></div>`,
         )
         .join('<i class="flow-arrow">→</i>')}</div>
       <dl class="words">
         <div><dt>原価</dt><dd>その工事にかかったお金(人工・材料・外注・経費)</dd></div>
         <div><dt>粗利(あらり)</dt><dd>売上 − 原価。その工事の「もうけ」</dd></div>
         <div><dt>実行予算</dt><dd>受注したあとに決める、「この工事で使うお金」の計画</dd></div>
         <div><dt>予実(よじつ)</dt><dd>予算と実績を比べること</dd></div>
       </dl>`,
    ),
  );

  // 4. 例: 1 つの工事で見ると
  const pts = [
    ["見積のとき", 20.1, 153840, null, ""],
    ["実行予算", 22.7, 173840, "+2.6", "段取りを見直して、人工を 1 人工減らした"],
    ["施工中の見込み", 22.3, 183580, "−0.4", "追加工事が出た(60,000 円の請求で合意)"],
    ["実績", 18.4, 152080, "−3.9", "撤去に手間がかかり、労務費と外注費が増えた"],
  ];
  out.push(
    frame(
      `${head("たとえば、この工事では", "「どの場面で、もうけが減ったか」が、ひと目で分かります", "デモの工事「杜の子保育園 給水管更新工事」(受注 764,580 円)の、粗利率(売上のうち、もうけの割合)の動きです。")}
       <div class="margin-chart">${pts
         .map(
           ([name, pct, profit, delta, why], i) =>
             `${
               i === 0
                 ? ""
                 : `<div class="mc-gap"><span class="chip ${delta.startsWith("+") ? "up" : "down"}">${delta} ポイント</span><p>${esc(why)}</p><i>→</i></div>`
             }<div class="mc-col${i === 3 ? " last" : ""}"><strong>${pct.toFixed(1)}<small>%</small></strong><div class="mc-bar" style="height:${Math.round(pct * 8)}px"></div><h3>${name}</h3><p>粗利 ${yen(profit)}</p></div>`,
         )
         .join("")}</div>
       <p class="foot-msg">実行予算では上がった粗利率が、最後に 18.4% まで下がりました。原因は労務費と外注費。次の見積では、撤去の人工を多めに見る、と振り返れます。</p>`,
    ),
  );

  // 5. 見積
  out.push(
    shotSlide({
      meta,
      stage: 0,
      kicker: "場面 1　見積",
      title: "見積を作りながら、原価と粗利がその場で見えます",
      lead: "材料は原価表から選び、人工と経費は「単価 × 数量」で足していくだけ。画面の右側に、もうけがいつも出ています。",
      shot: "estimate",
      points: [
        ["この見積で受注したときの粗利", "金額と、売上に対する割合(粗利率)の両方が出ます。明細を直すたびに、すぐ変わります。"],
        ["目標の粗利率を入れておける", "目標に届いているか、あといくら足りないかが分かります。"],
        ["原価と粗利の内訳は、社内だけ", "材料・人工・経費ごとの原価と粗利が見えるのは、この画面だけです。お渡しする見積書・契約書には載りません。"],
      ],
      tip: "「この値段で出して、いくら残るか」を、見積を出す前に確かめられます。",
    }),
  );

  // 6. 受注
  out.push(
    shotSlide({
      meta,
      stage: 1,
      kicker: "場面 2　受注",
      title: "受注したら、見積をそのまま引き継いで「実行予算」にします",
      lead: "実行予算は、この工事で使うお金の計画です。見積の明細がそのまま入るので、打ち直しはありません。",
      shot: "budget",
      points: [
        ["見積のときの数字と、横に並ぶ", "見積の数字は残したまま、となりに実行予算を作ります。どこを変えたかが一目で分かります。"],
        ["変えた所には、理由を残す", "「段取りを見直して 1 人工減らす」のように、ひとこと書いておけます。"],
        ["予算どおりなら、いくら残るか", "実行予算での粗利と粗利率が出ます。確定した予算は、あとから書き換えられません。"],
      ],
      tip: "実行予算が、このあとの「使いすぎていないか」を見るものさしになります。",
    }),
  );

  // 7. 施工中(考え方の図)
  const A = { spent: 594450, rest: 1054050, total: 1648500, budget: 1451900, sale: 1930660, profit: 282160, pct: 14.6, budgetPct: 24.8 };
  const W = 860; // 図の横幅(完成時の予想を、この幅にする)
  const px = (v) => Math.round((v / A.total) * W);
  out.push(
    frame(
      `${head("場面 3　施工中", "工事の途中で、「このままいくと、いくら残るか」が分かります", "使ったお金(自動で集まる)に、これから掛かりそうなお金(担当の方が入れる)を足すと、完成したときの原価が出ます。")}
       <div class="forecast">
         <div class="fc-row">
           <span class="fc-label">完成時の予想</span>
           <div class="fc-bar" style="width:${W}px">
             <div class="spent" style="width:${px(A.spent)}px"><b>もう使ったお金</b><span>${yen(A.spent)}</span><small>自動で集まる</small></div>
             <div class="rest"><b>これから掛かりそうなお金</b><span>${yen(A.rest)}</span><small>担当の方が入れる</small></div>
           </div>
           <span class="fc-total">${yen(A.total)}</span>
         </div>
         <div class="fc-row">
           <span class="fc-label">実行予算</span>
           <div class="fc-bar" style="width:${W}px"><div class="budget" style="width:${px(A.budget)}px"><span>${yen(A.budget)}</span></div><div class="over"></div></div>
           <span class="fc-total over-text">予算より<br>${yen(A.total - A.budget)} 多い</span>
         </div>
       </div>
       <div class="result">
         <div><small>売上の見込み</small><b>${yen(A.sale)}</b></div><i>−</i>
         <div><small>完成時の予想原価</small><b>${yen(A.total)}</b></div><i>=</i>
         <div class="hot"><small>完成時の予想粗利</small><b>${yen(A.profit)}</b><em>粗利率 ${A.pct}%(予算では ${A.budgetPct}% のはずだった)</em></div>
       </div>
       <p class="foot-msg">工事が終わる前に「予算を超えそうだ」と気づけるので、手を打てます。数字は、デモの工事「多賀城工場 プロセス配管工事」のものです。</p>`,
      { stage: 2 },
    ),
  );

  // 8. 施工中(画面)
  out.push(
    shotSlide({
      meta,
      stage: 2,
      kicker: "場面 3　施工中",
      title: "入れるのは「残りの見込み」だけ。あとは自動で集まります",
      lead: "費目(労務費・外注費・材料費・諸経費)ごとに、予算・使った分・完成時の予想が 1 行に並びます。",
      shot: "actuals",
      points: [
        ["使った分は、自動で集まる", "労務費は現場の日報から、材料費・外注費は仕入先の請求から、経費は領収書から集まります。"],
        ["入れるのは、ここだけ", "これから掛かりそうな金額を、費目ごとに入れます。"],
        ["予算を超えそうな費目が分かる", "完成時の予想と、実行予算との差が出ます。超えそうな費目は、赤い字と「+」で分かります。"],
      ],
      tip: "現場の入力は増えません。事務の方が「残りの見込み」を入れるだけで、完成時の粗利が出ます。",
    }),
  );

  // 9. 追加工事
  out.push(
    shotSlide({
      meta,
      stage: 2,
      kicker: "場面 3　施工中(追加工事・仕様変更)",
      title: "追加工事は、「かかるお金」と「もらうお金」を並べて残します",
      lead: "追加工事や仕様変更が出たら、1 行ずつ台帳に残します。請求もれと、「やったのに金額が決まっていない」を防ぎます。",
      shot: "changes",
      points: [
        ["かかるお金と、もらうお金が 1 行に", "追加でかかる原価と、追加で請求する額を並べ、差額を出します。"],
        ["決まっていない行は、赤く残る", "請求額がまだ決まっていない行は「未定」と出て、画面の上にも件数が出ます。"],
        ["合意できた分だけ、売上に足す", "元請けと合意できた追加請求は、施工中の予実と完工の比較で、売上に足されます。"],
      ],
      tip: "「追加でやった分を、ちゃんともらえているか」が、台帳を見れば分かります。",
    }),
  );

  // 10. 完工(画面)
  out.push(
    shotSlide({
      meta,
      stage: 3,
      kicker: "場面 4　完工",
      title: "工事が終わったら、最終の原価と粗利を確定します",
      lead: "確定すると、見積のとき・実行予算・施工中の見込み・実績の 4 つが、横に並びます。",
      shot: "completion",
      points: [
        ["粗利率の動きが、横に並ぶ", "前の場面から何ポイント上がったか・下がったかが出ます。"],
        ["どこで下がったかが分かる", "この工事は、最後の実績で 3.9 ポイント下がりました。"],
        ["確定した数字は、動かない", "確定のあとに日報や請求が増えても、確定した数字は変わりません。増えたときは画面でお知らせします。"],
      ],
      tip: "見積のときに思っていたもうけと、実際のもうけを、同じ画面で比べられます。",
    }),
  );

  // 11. 完工(費目ごとの図)
  const cats = [
    ["労務費", 450000, 495000, "撤去に手間がかかった"],
    ["外注費", 0, 38000, "保温工事を外注に出した"],
    ["材料費", 81240, 89500, "保温材・消耗品が増えた"],
    ["諸経費", 59500, 50000, "予算より少なく済んだ"],
  ];
  const CW = 540;
  const cpx = (v) => (v === 0 ? 0 : Math.max(3, Math.round((v / 495000) * CW)));
  const gk = Math.min(1, 165 / meta.gap.h, 1180 / meta.gap.w);
  out.push(
    frame(
      `${head("場面 4　完工", "「なぜ、もうけが減ったのか」を、費目ごとの数字で振り返れます", "実行予算と実績を、費目ごとに比べます。次の見積で直す所が分かります。")}
       <div class="cats">
         <div class="cats-legend"><span><i class="lg budget"></i>実行予算</span><span><i class="lg actual"></i>実績</span></div>
         ${cats
           .map(([name, b, a, why]) => {
             const d = a - b;
             return `<div class="cat"><h3>${name}</h3>
               <div class="cat-bars">
                 <div class="cb"><i class="budget" style="width:${cpx(b)}px"></i><span>${yen(b)}</span></div>
                 <div class="cb"><i class="actual" style="width:${cpx(a)}px"></i><span><b>${yen(a)}</b></span></div>
               </div>
               <div class="cat-diff ${d > 0 ? "over" : "under"}"><b>${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("ja-JP")} 円</b><small>${esc(why)}</small></div>
             </div>`;
           })
           .join("")}
       </div>
       <figure class="mini" style="width:${Math.round(meta.gap.w * gk)}px"><img src="${img("gap")}" alt=""><figcaption>実際の画面。差が出た費目の一覧と、次の見積に生かすための振り返りのメモを残せます。</figcaption></figure>`,
      { stage: 3 },
    ),
  );

  // 12. 現場の手間は増えない
  const src = [
    ["現場の日報", "作業員の方がスマホで入れる、いつもの日報", "労務費", "作業時間 × 時給"],
    ["仕入先・協力会社からの請求書", "事務の方が登録する、いつもの請求書", "材料費・外注費・リース代", "請求額"],
    ["領収書", "現場で使った経費の領収書", "諸経費", "領収額"],
  ];
  out.push(
    frame(
      `${head("しくみ", "原価のために、同じことをもう一度入力する必要はありません", "原価は、ふだんの仕事で入れているものから、自動で集まります。")}
       <div class="src">
         <div class="src-head"><span>ふだん入れているもの</span><span></span><span>原価のどこに入るか</span></div>
         ${src
           .map(
             ([a, ad, b, bd]) =>
               `<div class="src-row"><div class="src-in"><h3>${esc(a)}</h3><p>${esc(ad)}</p></div><i>→<small>自動</small></i><div class="src-out"><h3>${esc(b)}</h3><p>${esc(bd)}</p></div></div>`,
           )
           .join("")}
       </div>
       <ul class="safe">
         <li><b>原価を見られる人を限る</b><span>原価と粗利の画面を開けるのは、事務と管理者の方だけです。</span></li>
         <li><b>原価は紙に出ない</b><span>原価の画面は印刷できず、見積書・契約書にも載りません。</span></li>
         <li><b>だれが、いつ変えたかが残る</b><span>予算の確定・見込みの保存・台帳の修正などを記録します。</span></li>
       </ul>`,
    ),
  );

  // ---- ここから、メニューごとの説明
  // メニューの全体
  const menu = [
    ["ホーム", "今日の状況と、今日やることが 1 画面で分かります。", "全員", "ok"],
    ["REPORT3入力(日報)", "現場の作業内容・時間・写真を出します。作業員の方はスマホから。", "全員", "part", "スマホ版は使えます / パソコン版は見本"],
    ["案件管理", "工事の一覧。実行予算・予実・追加工事・完工の確定は、ここから開きます。", "全員", "ok"],
    ["見積・請求", "見積書・契約書・請求書を作ります。原価と粗利を見ながら見積を作れます。", "事務・管理者", "ok"],
    ["原価表", "仕入先の原価表(CSV)を取り込み、見積の材料選びに使います。", "事務・管理者", "ok"],
    ["原価管理", "受注した工事の売上・原価・利益を、月ごと・工事ごとに見ます。", "事務・管理者", "soon", "見本の数字(これから実データに)"],
    ["工事概況", "全部の工事の売上・原価・利益と進み具合を一覧にして、印刷できます。", "事務・管理者", "soon", "見本の数字(これから実データに)"],
    ["スケジュール", "カレンダー・ホワイトボード・手配表で、予定と人の割り当てを決めます。", "全員", "ok"],
    ["通知", "自分あてのお知らせが届きます。開くと既読になります。", "全員", "ok"],
    ["マスタ管理", "客先・単価・工種・社員・部署・役職・資格を登録します。", "事務・管理者", "ok"],
    ["設定", "書類に印字する自社の情報(住所・振込先など)と、画面の外観を決めます。", "事務・管理者", "ok"],
    ["スマホの画面(現場用)", "作業員の方が、現場からスマホで使う画面です。日報を出せます。", "作業員・現場リーダー", "part", "日報は使えます / ホームは見本"],
  ];
  out.push(
    frame(
      `${head("メニューの全体", "左のメニューは 11 個。それぞれ、こういう所です", "ここまでの「工事ごとのもうけ」の話は、<b>案件管理</b>と<b>見積・請求</b>の中の画面です。ほかのメニューも順にご紹介します。")}
       <ul class="menu">${menu
         .map(
           ([n, d, who, st, note]) =>
             `<li><div class="menu-top"><h3>${esc(n)}</h3><span class="who">${esc(who)}</span><span class="st ${st}">${esc(note ?? "使えます")}</span></div><p>${esc(d)}</p></li>`,
         )
         .join("")}</ul>`,
    ),
  );

  // ホーム
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: ホーム",
      title: "開いたら、今日の状況と「今日やること」が分かります",
      lead: "朝いちばんに見る画面です。数字のカードを押すと、その一覧へ進みます。",
      shot: "home",
      points: [
        ["今日の数字が 4 つ並ぶ", "日報の入力率・承認待ちの日報・未入金の請求・今期の利益率(概算)が出ます。"],
        ["今日やることが、上から順に", "手配の不足や、承認待ちの日報など、対応が要るものだけが並びます。"],
        ["今日動いている現場", "現場ごとに、手配した人数と、日報が出た人数が分かります。"],
      ],
    }),
  );

  // スケジュール 1: 手配表(週)
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: スケジュール(手配表)",
      title: "だれがどの現場に行くか、1 週間ぶんを 1 枚で見られます",
      lead: "現場ごとに、その日に要る人数と、割り当てた人数が並びます。印刷と CSV 出力もできます。",
      shot: "schWeek",
      maxHeight: 400,
      points: [
        ["日ごとの人数が分かる", "「割り当てた人数 / 要る人数」が、日ごとに出ます。"],
        ["足りない日は、赤く出る", "人が足りない現場と日が、赤い枠と数字で分かります。"],
        ["現場ごとに 1 行", "現場の色を分けられるので、どの現場の予定かがすぐ分かります。"],
      ],
    }),
  );

  // スケジュール 2: 人員割当(日)
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: スケジュール(人員割当)",
      title: "人が足りない所は、ボタンを押すだけで埋められます",
      lead: "日を選ぶと、その日にやることが上に出ます。空いている方の名前を押せば、そのまま配置されます。",
      shot: "schDay",
      maxHeight: 400,
      points: [
        ["その日のやることが出る", "「どの現場に、あと何名」が、上から順に並びます。"],
        ["名前のボタンを押すだけ", "その日に空いている方が候補に出ます。押すと配置され、すぐ保存されます。"],
        ["自分で動かすこともできる", "待機中の方を、空いた枠へ置けます。同じ人を同じ日に 2 つの現場へは入れられません。"],
      ],
    }),
  );

  // スケジュール 3: ホワイトボード
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: スケジュール(ホワイトボード・カレンダー)",
      title: "人ごとの 1 週間も、月の予定も、同じデータから見られます",
      lead: "ホワイトボードは人ごと、カレンダーは月ごとの表示です。どの表示で直しても、ほかの表示に反映されます。",
      shot: "schBoard",
      maxHeight: 400,
      points: [
        ["人ごとに 1 行", "だれが、どの日に、どの現場へ入っているかが横に並びます。"],
        ["空きを押して割り当てる", "空いている枠を押すと、その日の現場に割り当てられます。何人かまとめても入れられます。"],
        ["入っている現場は色で分かる", "現場ごとの色がそのまま出ます。カレンダー表示では、月の工期が帯で見られます。"],
      ],
    }),
  );

  // 案件管理
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: 案件管理",
      title: "見積中から完工まで、すべての工事を 1 つの一覧で見られます",
      lead: "案件名を押すと、その工事の詳細へ。実行予算・予実・追加工事・完工の確定は、そこから開きます。",
      shot: "projects",
      maxHeight: 400,
      points: [
        ["いまの件数が上に出る", "見積中・工事中・完工の件数と、見積期限や終了予定を過ぎた件数が分かります。"],
        ["ステータスは一覧で変えられる", "「見積 → 受注・工事中 → 完工」を、一覧の上でそのまま切り替えられます。"],
        ["人工や金額も横に並ぶ", "日報から数えた実際の人工と、請負金額・原価・粗利が、案件ごとに並びます。"],
      ],
    }),
  );

  // 見積・請求
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: 見積・請求",
      title: "見積書・契約書・請求書を、同じ内容から作れます",
      lead: "見積を作ると、お客様に出す見積書がそのままできます。受注したら、契約書と請求書に引き継げます。",
      shot: "estDoc",
      maxHeight: 400,
      points: [
        ["お客様向けの PDF を出す", "原価と粗利は載りません。番号は自動で振られます。"],
        ["契約書も同じ内容から", "工事名・工期・金額が見積から入るので、打ち直しはありません。"],
        ["印鑑と印字を選べる", "どの印鑑を押すか、どの項目を印字するかを、書類ごとに選べます。"],
      ],
    }),
  );

  // 原価管理・工事概況(見本の数字)
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: 原価管理・工事概況",
      title: "会社全体の売上・原価・利益も、月ごと・工事ごとに見られます",
      lead: "工事 1 件ずつの数字を、会社全体でまとめて見る画面です。いまは見本の数字で、これから実データにつなぎます。",
      shot: "cost",
      maxHeight: 400,
      points: [
        ["全体の数字が上に出る", "売上・原価・利益額・利益率の合計です。工事ごとの表も、この下に並びます。"],
        ["月ごとの動きが分かる", "売上・原価・利益を、月ごとの棒で比べられます。"],
        ["利益率の高い工事・低い工事", "利益率の順位と、利益率が低い工事が横に出ます。工事概況では、一覧を印刷できます。"],
      ],
    }),
  );

  // スマホの日報
  out.push(
    shotSlide({
      meta,
      stage: null,
      kicker: "メニュー: REPORT3入力(スマホの日報)",
      title: "現場の日報は、スマホで選んで出すだけです",
      lead: "作業員の方が入れるのは、これだけです。ここで出した時間が、工事の労務費になります。",
      shot: "spReport",
      points: [
        ["現場と日付を選ぶ", "工事中の現場の一覧から選びます。日付は、今日がはじめから入っています。"],
        ["作業の種類を選ぶ", "大分類 → 中分類 → 小分類の順に選びます。文字を打つ必要はありません。"],
        ["時間はつまみを動かす", "作業時間をつまみで決めます。メモと、現場の写真(位置情報つき)も付けられます。"],
      ],
      tip: "1 日に複数の作業があるときは、行を足して出せます。出した日報は、現場リーダー・事務の方が承認します。",
    }),
  );

  // 準備の画面
  const prep = [
    ["原価表", "仕入先から届く原価表(CSV)を取り込みます。取り込んだ材料は、見積を作るときに選べます。同じ品番は上書き、無い材料は追加されます。"],
    ["マスタ管理", "客先・単価・工種と、社員・部署・役職・資格を登録します。社員の時給を入れると、労務費が実際の金額で出ます。"],
    ["設定", "会社名・住所・インボイスの登録番号・お振込先を入れます。見積書・契約書・請求書の発行元として印字されます。"],
    ["通知", "自分あてのお知らせが届きます。種類と、未読・既読でしぼり込めます。開くと既読になります。"],
  ];
  out.push(
    frame(
      `${head("メニュー: 原価表・マスタ管理・設定・通知", "はじめに 1 度入れておく画面と、お知らせの画面です", "使いはじめる前に、原価表・マスタ・自社の情報を入れておきます。そのあとは、変わったときだけ直します。")}
       <ol class="ask four">${prep.map(([h, d], i) => `<li><b>${i + 1}</b><div><h3>${esc(h)}</h3><p>${esc(d)}</p></div></li>`).join("")}</ol>`,
    ),
  );

  // これから・お願い
  const ask = [
    ["協力会社の一覧", "外注費を協力会社ごとに並べ、発注額・支払済み・支払予定を見られるようにします。見積にも外注費の欄を足します。"],
    ["工種の分け方", "完工した工事の実績を、同じ工種の次の見積で参考に出せるようにします。"],
    ["人別の労務単価(時給)", "いまは時給が入っていない方が多く、労務費が概算になっています。入れていただくと、実際の金額で出ます。"],
  ];
  out.push(
    frame(
      `${head("これから", "次の 3 つを教えていただければ、さらに使いやすくできます", "「見本」と書いた画面(原価管理・工事概況・パソコン版の日報・スマホのホーム)のほかは、いますぐお使いいただけます。下の 3 つが決まりしだい、続きを進めます。")}
       <ol class="ask">${ask.map(([h, d], i) => `<li><b>${i + 1}</b><div><h3>${esc(h)}</h3><p>${esc(d)}</p></div></li>`).join("")}</ol>
       <div class="try"><h3>まずは、体験版でお試しください</h3><p>本物の画面を、光っている所を押しながら進める体験版(HTML ファイル 1 つ)をご用意しています。見積から完工の振り返りまで、15 分ほどでひととおり確かめられます。</p></div>`,
    ),
  );
  return out;
}

const CSS = `
@page { size: 1280px 720px; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; }
body { font-family: "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", sans-serif; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.slide { position: relative; width: 1280px; height: 720px; padding: 40px 50px 46px; overflow: hidden; page-break-after: always; break-after: page; background: #fff; }
.slide footer { position: absolute; left: 50px; right: 50px; bottom: 16px; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
header { margin-bottom: 16px; }
.kicker { font-size: 14px; font-weight: 800; color: #1d4ed8; letter-spacing: .04em; margin-bottom: 6px; }
h2 { font-size: 31px; font-weight: 800; line-height: 1.35; letter-spacing: .01em; }
header .lead { margin-top: 8px; font-size: 16.5px; line-height: 1.65; color: #334155; max-width: 1100px; }
.foot-msg { position: absolute; left: 50px; right: 50px; bottom: 52px; background: #eff6ff; border-left: 6px solid #1d4ed8; border-radius: 6px; padding: 13px 18px; font-size: 16px; line-height: 1.65; font-weight: 700; color: #1e3a8a; }

/* いまの場面(右上) */
.crumbs { position: absolute; right: 50px; top: 36px; display: flex; gap: 6px; list-style: none; }
.crumbs li { font-size: 12px; font-weight: 800; color: #94a3b8; border: 1.5px solid #e2e8f0; border-radius: 999px; padding: 4px 12px; }
.crumbs li.now { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }

/* 表紙 */
.slide.plain { padding: 0; background: linear-gradient(150deg, #14294a, #1a3a6a 60%, #1d4ed8); color: #fff; }
.cover { padding: 86px 80px; }
.cover .to { font-size: 22px; font-weight: 800; }
.cover .what { margin-top: 70px; font-size: 16px; font-weight: 700; color: #bfdbfe; letter-spacing: .04em; }
.cover h1 { margin-top: 14px; font-size: 50px; line-height: 1.4; font-weight: 800; }
.cover .lead { margin-top: 30px; font-size: 20px; line-height: 1.8; color: #dbeafe; }
.cover .from { position: absolute; left: 80px; bottom: 60px; font-size: 16px; color: #dbeafe; }

/* 2. お困りごと → SAKURA OS では */
.change { margin-top: 4px; }
.change-head { display: grid; grid-template-columns: 1fr 60px 1fr; font-size: 14px; font-weight: 800; color: #64748b; margin-bottom: 8px; }
.change-head span:last-child { color: #1d4ed8; }
.change-row { display: grid; grid-template-columns: 1fr 60px 1fr; align-items: stretch; margin-bottom: 16px; }
.change-row .before, .change-row .after { border-radius: 12px; padding: 24px 22px; font-size: 19.5px; line-height: 1.6; display: flex; gap: 14px; align-items: center; }
.change-row .before { background: #f1f5f9; color: #334155; }
.change-row .before b { flex: none; width: 30px; height: 30px; border-radius: 50%; background: #64748b; color: #fff; font-size: 15px; display: flex; align-items: center; justify-content: center; }
.change-row .after { background: #1d4ed8; color: #fff; font-weight: 800; }
.change-row .arrow { font-style: normal; align-self: center; text-align: center; font-size: 28px; color: #1d4ed8; font-weight: 800; }

/* 3. 流れ */
.flow { display: flex; align-items: stretch; gap: 8px; margin-top: 46px; }
.flow-card { flex: 1; border: 2px solid #cbd5e1; border-radius: 14px; padding: 34px 22px 30px; position: relative; }
.flow-no { position: absolute; left: 16px; top: -16px; width: 32px; height: 32px; border-radius: 50%; background: #1d4ed8; color: #fff; font-weight: 800; font-size: 16px; display: flex; align-items: center; justify-content: center; }
.flow-card h3 { font-size: 26px; font-weight: 800; color: #1e3a8a; }
.flow-card .q { margin-top: 14px; font-size: 21px; font-weight: 800; line-height: 1.5; min-height: 64px; }
.flow-card .d { margin-top: 18px; font-size: 16px; line-height: 1.7; color: #334155; }
.flow-arrow { font-style: normal; align-self: center; font-size: 24px; color: #94a3b8; font-weight: 800; }
.words { position: absolute; left: 50px; right: 50px; bottom: 52px; display: grid; grid-template-columns: 1fr 1fr; gap: 8px 30px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 20px; }
.words div { display: flex; gap: 12px; align-items: baseline; font-size: 14.5px; line-height: 1.6; }
.words dt { flex: none; width: 108px; font-weight: 800; color: #1e3a8a; }
.words dd { color: #334155; }

/* 4. 粗利率の動き */
.margin-chart { display: flex; align-items: flex-end; justify-content: center; margin-top: 0; height: 350px; }
.mc-col { width: 172px; text-align: center; }
.mc-col strong { display: block; font-size: 46px; font-weight: 800; color: #1e3a8a; line-height: 1.1; font-variant-numeric: tabular-nums; }
.mc-col strong small { font-size: 22px; margin-left: 2px; }
.mc-bar { width: 120px; margin: 8px auto 0; background: #1d4ed8; border-radius: 8px 8px 0 0; }
.mc-col.last strong { color: #b91c1c; }
.mc-col.last .mc-bar { background: #dc2626; }
.mc-col h3 { padding-top: 10px; border-top: 2px solid #cbd5e1; font-size: 17px; font-weight: 800; }
.mc-col p { margin-top: 3px; font-size: 13.5px; color: #475569; }
.mc-gap { width: 150px; align-self: center; text-align: center; padding: 0 6px 30px; }
.mc-gap p { margin-top: 8px; font-size: 13.5px; line-height: 1.55; color: #334155; min-height: 64px; }
.mc-gap i { font-style: normal; font-size: 24px; color: #94a3b8; font-weight: 800; }
.chip { display: inline-block; border-radius: 999px; padding: 5px 12px; font-size: 14.5px; font-weight: 800; }
.chip.up { background: #dcfce7; color: #166534; }
.chip.down { background: #fee2e2; color: #b91c1c; }

/* 画面の写真 */
.side { display: flex; gap: 40px; align-items: flex-start; }
.stack { display: flex; flex-direction: column; gap: 16px; align-items: center; }
.shot { flex: none; }
.shot-in { position: relative; border: 2px solid #cbd5e1; border-radius: 10px; box-shadow: 0 6px 20px rgba(15, 23, 42, .14); background: #fff; }
.shot-in img { border-radius: 8px; }
.shot-in img, .mini img { display: block; width: 100%; height: auto; }
.shot figcaption, .mini figcaption { margin-top: 6px; font-size: 12.5px; color: #475569; }
.pin.above { transform: translate(-30%, -108%); }
.pin { position: absolute; transform: translate(-115%, -50%); width: 30px; height: 30px; border-radius: 50%; background: #f59e0b; color: #111827; border: 2.5px solid #fff; box-shadow: 0 2px 6px rgba(0, 0, 0, .4); font-size: 16px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.points { list-style: none; display: flex; gap: 22px; }
.points.col { flex-direction: column; flex: 1; padding-top: 4px; }
.points.row { width: 100%; }
.points.row li { flex: 1; }
.points li { display: flex; gap: 12px; }
.num { flex: none; width: 32px; height: 32px; border-radius: 50%; background: #f59e0b; color: #111827; font-size: 16px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.points h3 { font-size: 19px; font-weight: 800; line-height: 1.45; margin-bottom: 5px; }
.points p { font-size: 15.5px; line-height: 1.7; color: #334155; }
.points.row h3 { font-size: 18px; }
.points.row p { font-size: 14.5px; }

/* 7. 予想の図 */
.forecast { margin-top: 26px; }
.fc-row { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
.fc-label { flex: none; width: 112px; font-size: 15.5px; font-weight: 800; text-align: right; }
.fc-bar { flex: none; display: flex; height: 132px; }
.fc-bar > div { display: flex; flex-direction: column; justify-content: center; padding: 0 16px; line-height: 1.35; }
.fc-bar b { font-size: 15.5px; }
.fc-bar span { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; }
.fc-bar small { font-size: 12.5px; opacity: .9; }
.fc-bar .spent { background: #1e3a8a; color: #fff; border-radius: 10px 0 0 10px; }
.fc-bar .rest { flex: 1; background: repeating-linear-gradient(135deg, #bfdbfe, #bfdbfe 10px, #dbeafe 10px, #dbeafe 20px); color: #1e3a8a; border-radius: 0 10px 10px 0; border: 2px dashed #1d4ed8; border-left: 0; }
.fc-row:nth-child(2) .fc-bar { height: 66px; }
.fc-bar .budget { background: #94a3b8; color: #fff; border-radius: 10px 0 0 10px; }
.fc-bar .over { flex: 1; padding: 0; border: 2px dashed #dc2626; border-left: 0; border-radius: 0 10px 10px 0; background: #fee2e2; }
.fc-total { flex: none; font-size: 19px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.35; }
.fc-total.over-text { font-size: 15.5px; color: #b91c1c; }
.result { display: flex; align-items: stretch; justify-content: center; gap: 16px; margin-top: 44px; }
.result > div { border: 2px solid #cbd5e1; border-radius: 12px; padding: 20px 28px; min-width: 250px; line-height: 1.45; }
.result small { display: block; font-size: 13.5px; font-weight: 800; color: #475569; }
.result b { font-size: 31px; font-variant-numeric: tabular-nums; }
.result i { font-style: normal; align-self: center; font-size: 28px; font-weight: 800; color: #64748b; }
.result .hot { border-color: #1d4ed8; background: #eff6ff; }
.result em { display: block; font-style: normal; font-size: 13.5px; font-weight: 800; color: #b91c1c; }

/* 11. 費目ごと */
.cats-legend { display: flex; gap: 22px; font-size: 13.5px; font-weight: 700; color: #334155; margin: -8px 0 6px 132px; }
.lg { display: inline-block; width: 26px; height: 12px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
.budget { background: #94a3b8; }
.actual { background: #1e3a8a; }
.cat { display: grid; grid-template-columns: 120px 1fr 340px; align-items: center; gap: 12px; padding: 13px 0; border-top: 1px solid #e2e8f0; }
.cat h3 { font-size: 19px; font-weight: 800; }
.cb { display: flex; align-items: center; gap: 10px; height: 23px; }
.cb i { display: block; height: 17px; border-radius: 0 4px 4px 0; }
.cb span { font-size: 14.5px; font-variant-numeric: tabular-nums; color: #334155; }
.cat-diff b { display: block; font-size: 23px; font-variant-numeric: tabular-nums; }
.cat-diff small { font-size: 13.5px; color: #334155; }
.cat-diff.over b { color: #b91c1c; }
.cat-diff.under b { color: #15803d; }
.mini { position: absolute; left: 50px; bottom: 42px; }
.mini img { border: 2px solid #cbd5e1; border-radius: 8px; }

/* 12. しくみ */
.src-head, .src-row { display: grid; grid-template-columns: 1fr 90px 1fr; align-items: stretch; }
.src-head { font-size: 13.5px; font-weight: 800; color: #64748b; margin-bottom: 6px; }
.src-row { margin-bottom: 16px; }
.src-in, .src-out { border-radius: 12px; padding: 20px 24px; }
.src-in { background: #f1f5f9; }
.src-out { background: #1e3a8a; color: #fff; }
.src-row h3 { font-size: 22px; font-weight: 800; }
.src-row p { font-size: 15.5px; margin-top: 4px; opacity: .9; }
.src-row i { font-style: normal; text-align: center; align-self: center; font-size: 26px; font-weight: 800; color: #1d4ed8; line-height: 1; }
.src-row i small { display: block; font-size: 12px; margin-top: 2px; }
.safe { list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 34px; }
.safe li { border: 2px solid #cbd5e1; border-radius: 12px; padding: 20px 22px; }
.safe b { display: block; font-size: 19px; margin-bottom: 5px; color: #1e3a8a; }
.safe span { font-size: 15.5px; line-height: 1.65; color: #334155; }

/* 13. お願い */
.ask { list-style: none; display: flex; flex-direction: column; gap: 20px; margin-top: 10px; }
.ask li { display: flex; gap: 18px; align-items: center; border: 2px solid #cbd5e1; border-radius: 12px; padding: 24px 26px; }
.ask li > b { flex: none; width: 42px; height: 42px; border-radius: 50%; background: #1d4ed8; color: #fff; font-size: 21px; display: flex; align-items: center; justify-content: center; }
.ask h3 { font-size: 23px; font-weight: 800; }
.ask p { margin-top: 5px; font-size: 16px; line-height: 1.65; color: #334155; }
.try { position: absolute; left: 50px; right: 50px; bottom: 52px; background: #1e3a8a; color: #fff; border-radius: 12px; padding: 16px 24px; }
.try h3 { font-size: 20px; font-weight: 800; }
.try p { margin-top: 4px; font-size: 15px; line-height: 1.7; color: #dbeafe; }

/* メニューの全体 */
.menu { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 11px 16px; margin-top: 2px; }
.menu li { border: 2px solid #cbd5e1; border-radius: 10px; padding: 12px 16px 13px; }
.menu-top { display: flex; align-items: center; gap: 10px; }
.menu h3 { font-size: 18px; font-weight: 800; color: #1e3a8a; }
.menu .who { font-size: 12px; font-weight: 700; color: #475569; background: #f1f5f9; border-radius: 99px; padding: 2px 10px; }
.menu .st { margin-left: auto; font-size: 12px; font-weight: 800; border-radius: 99px; padding: 2px 10px; }
.menu .st.ok { color: #166534; background: #dcfce7; }
.menu .st.part { color: #92400e; background: #fef3c7; }
.menu .st.soon { color: #475569; background: #e2e8f0; }
.menu p { margin-top: 3px; font-size: 14px; line-height: 1.55; color: #334155; }
.ask.four { gap: 12px; margin-top: 4px; }
.ask.four li { padding: 16px 24px; }
`;

// ====================== 実行 ======================
mkdirSync(OUT, { recursive: true });
if (!RENDER_ONLY) await capture();
if (!existsSync(META)) throw new Error("写真がありません(--render-only を外して撮ってください)");
const meta = JSON.parse(readFileSync(META, "utf8"));
for (const s of SCREENS) {
  if (!existsSync(join(SHOTS, `${s.name}.png`)) || !meta[s.name]) throw new Error(`写真がありません: ${s.name}(--render-only を外して撮ってください)`);
}
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>SAKURA OS 工事ごとの原価と粗利の管理のご紹介(さくら株式会社様)</title><style>${CSS}</style></head><body>${slides(meta).join("")}</body></html>`;
const htmlPath = join(OUT, "sakura-os-yojitsu-teian.html");
const pdfPath = join(OUT, "sakura-os-yojitsu-teian.pdf");
writeFileSync(htmlPath, html);
{
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  await page.goto(`file:///${htmlPath.replace(/\\/g, "/")}`, { waitUntil: "load" });
  await page.pdf({ path: pdfPath, width: "1280px", height: "720px", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } });
  await browser.close();
}
console.log(`提案資料: ${pdfPath}`);
