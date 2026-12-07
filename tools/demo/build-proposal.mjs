/**
 * 提案資料(PDF)を作る: 「予実原価管理 機能のご紹介」(さくら株式会社様あて)。
 *
 *   node tools/demo/build-proposal.mjs                 … 本物の画面を撮って、PDF を作る(データは変えない。見るだけ)
 *   node tools/demo/build-proposal.mjs --render-only   … 前回の写真で PDF だけ作り直す(文面を直したとき用)
 *
 * - 構成は、見積 → 受注 → 施工 → 完工 の 4 段階(さくら様からいただいた要望の流れ)に合わせる
 * - 画面の写真は、デモの案件(架空)だけを撮る。左のメニュー(ログインしている人の名前が出る)は写さない
 * - 出力: tools/demo/out/sakura-os-yojitsu-teian.pdf(と、同じ内容の .html)。リポジトリには入れない
 * - 前提は build-tutorial.mjs と同じ(開発サーバー・クイックログイン・デモデータ。demo-completed-project.sql まで流してあること)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, OUT, PREP, signIn } from "./demo-lib.mjs";

const RENDER_ONLY = process.argv.includes("--render-only");
const SHOTS = join(OUT, "proposal-shots");
const P_ACTIVE = "de000000-0000-4000-8002-000000000005"; // 多賀城工場 プロセス配管工事(工事中)
const P_DONE = "de000000-0000-4000-8002-000000000002"; // 杜の子保育園 給水管更新工事(完工)
const E_DONE = "de000000-0000-4000-8003-000000000002"; // その見積

// 撮る画面の大きさ。左のメニュー(幅 192)は切り落とす
const VIEW = { width: 1300, height: 780 };
const SIDEBAR = 192;

/** 撮る画面: [名前, パス, 上に合わせる場所(無ければ画面の先頭)] */
const SCREENS = [
  ["estimate", `/pc/estimates/${E_DONE}`, null],
  ["budget", `/pc/projects/${P_DONE}/budget`, "dl"],
  ["actuals", `/pc/projects/${P_ACTIVE}/actuals`, "dl"],
  ["changes", `/pc/projects/${P_ACTIVE}/changes`, "dl"],
  ["completion", `/pc/projects/${P_DONE}/completion`, "dl"],
  ["completion-table", `/pc/projects/${P_DONE}/completion`, "#four-point-title"],
];

async function capture() {
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1.5, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await context.addInitScript(PREP);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  try {
    await signIn(page, "事務");
    for (const [name, path, anchor] of SCREENS) {
      await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
      if (anchor) {
        await page.locator(anchor).first().evaluate((el) => {
          const top = el.getBoundingClientRect().top + scrollY - 16;
          scrollTo(0, Math.max(0, top));
        });
      }
      // 担当者の名前(本物の社員の名前)は写さない
      await page.evaluate(() => {
        for (const label of document.querySelectorAll("label")) {
          if (!/^(担当|担当者|案件責任者)/.test(label.textContent.trim())) continue;
          const el = label.querySelector("select, input") ?? (label.htmlFor ? document.getElementById(label.htmlFor) : null);
          if (el) el.style.color = "transparent";
        }
      });
      await page.mouse.move(-10, -10);
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(SHOTS, `${name}.png`), clip: { x: SIDEBAR, y: 0, width: VIEW.width - SIDEBAR, height: VIEW.height } });
      console.log(`撮りました: ${name}`);
    }
  } finally {
    await context.close();
    await browser.close();
  }
}

// ====================== 文面 ======================

const STAGES = [
  ["①", "見積"],
  ["②", "受注"],
  ["③", "施工"],
  ["④", "完工"],
];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const img = (name) => `data:image/png;base64,${readFileSync(join(SHOTS, `${name}.png`)).toString("base64")}`;
const FOOT_NOTE = "画面の案件名・取引先・金額は、すべて架空のデモ用のものです。";

function frame(body, { pageNo, plain = false } = {}) {
  return `<section class="slide${plain ? " plain" : ""}">${body}${
    plain ? "" : `<footer><span>さくら株式会社様　SAKURA OS 予実原価管理</span><span>${FOOT_NOTE}</span><span>${pageNo}</span></footer>`
  }</section>`;
}

/** 画面の写真 + 番号つきの説明のページ */
function screenSlide({ pageNo, stage, title, shot, points, note }) {
  const [mark, name] = STAGES[stage];
  return frame(
    `<header><span class="tag">${mark}　${name}</span><h2>${esc(title)}</h2></header>
     <div class="cols">
       <figure><img src="${img(shot)}" alt=""></figure>
       <ol class="points">${points.map(([h, t], i) => `<li><b class="num">${i + 1}</b><div><h3>${esc(h)}</h3><p>${esc(t)}</p></div></li>`).join("")}</ol>
     </div>
     ${note ? `<p class="aside">${esc(note)}</p>` : ""}`,
    { pageNo },
  );
}

function slides() {
  const out = [];
  let n = 1;

  // 1. 表紙
  out.push(
    frame(
      `<div class="cover">
         <p class="to">さくら株式会社 御中</p>
         <h1>SAKURA OS<br>予実原価管理 機能のご紹介</h1>
         <div class="flow">${STAGES.map(([m, s]) => `<span>${m}　${s}</span>`).join('<i>→</i>')}</div>
         <p class="lead">見積から完工まで、工事ごとの原価と粗利を、ひとつながりで見られるようにしました。</p>
         <p class="from">2026 年 12 月　株式会社 AIscratch</p>
         <p class="small">${FOOT_NOTE}画面は現時点のもので、ご相談のうえ変更できます。</p>
       </div>`,
      { plain: true },
    ),
  );

  // 2. ご要望と対応
  n += 1;
  const req = [
    ["①", "見積", "予定原価・予定粗利の算出", "材料は原価表から、人工は単価 × 数量で積み上げ、原価と粗利をその場で表示", "done", "外注費の欄 / 費目ごとの目標粗利率 / 工種ごとの過去の実績"],
    ["②", "受注", "実行予算の策定", "見積の積算を引き継いで実行予算を作成。見積時の数字と並べ、変えた理由を残し、版として確定", "done", "—"],
    ["③", "施工", "実績原価の集計・予実管理", "日報・仕入の請求・領収書から発生済みを自動で集計。残りの見込みを足して、完成時の予想原価・粗利を表示", "done", "協力会社ごとの発注額・支払済み・支払予定"],
    ["③", "施工", "追加工事・仕様変更の管理", "1 行に追加原価と追加請求額を並べる台帳。請求額が未定の行を目立たせ、合意済みの分を売上に反映", "done", "—"],
    ["④", "完工", "最終原価・実績粗利の確定と比較", "最終原価を確定し、見積時・実行予算・施工中の見込み・実績の 4 時点を比較。粗利率の動きと、差が出た費目を表示", "done", "次の見積に使う実績を選ぶ"],
  ];
  out.push(
    frame(
      `<header><span class="tag">ご要望</span><h2>いただいたご要望と、今回できるようになったこと</h2></header>
       <table class="req">
         <thead><tr><th>段階</th><th>ご要望</th><th>SAKURA OS でできること</th><th>これから対応するもの</th></tr></thead>
         <tbody>${req
           .map(([m, s, want, can, , later]) => `<tr><th><span class="tag sm">${m}　${s}</span></th><td class="want">${esc(want)}</td><td><span class="ok">対応済み</span>${esc(can)}</td><td class="later">${esc(later)}</td></tr>`)
           .join("")}</tbody>
       </table>
       <p class="aside">「これから対応するもの」は、工種の分け方や協力会社の一覧など、さくら様に教えていただきたいことが決まりしだい進めます(最後のページにまとめています)。</p>`,
      { pageNo: n },
    ),
  );

  // 3. 全体像
  n += 1;
  const flow = [
    ["①", "見積", "予定原価・予定粗利", "材料・人工・経費を積み上げて、原価と粗利を出す", "20.1%", "見積時の粗利率"],
    ["②", "受注", "実行予算", "見積の積算を引き継ぎ、受注後に見直した数字を、理由と一緒に残す", "22.7%", "予算上の粗利率"],
    ["③", "施工", "予実・完成時の予想", "発生済み + 残りの見込みで、完成時の粗利を工事の途中で見る", "22.3%", "施工中の予想粗利率"],
    ["④", "完工", "最終原価・実績粗利", "4 つの時点を並べて、どこで差が出たかを振り返る", "18.4%", "実績の粗利率"],
  ];
  out.push(
    frame(
      `<header><span class="tag">全体像</span><h2>4 つの段階で、1 つの工事の原価と粗利を追いかけます</h2></header>
       <div class="stages">${flow
         .map(([m, s, h, t, v, vl]) => `<div class="stage"><span class="tag sm">${m}　${s}</span><h3>${esc(h)}</h3><p>${esc(t)}</p><strong>${v}</strong><small>${esc(vl)}</small></div>`)
         .join('<i>→</i>')}</div>
       <p class="aside">数字は、デモの工事「杜の子保育園 給水管更新工事」(架空)のものです。実行予算で人工を見直して粗利率が上がり、施工の後半に労務費と外注費が増えて、実績では下がったことが読み取れます。</p>
       <div class="callout"><b>現場の入力は増えません。</b>労務費は現場の日報から、材料費・外注費は仕入の請求から、経費は領収書から自動で集まります。原価のために、同じことをもう一度入力する必要はありません。</div>`,
      { pageNo: n },
    ),
  );

  // 4. 見積
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 0,
      title: "材料と人工を積み上げると、原価と粗利がその場で出ます",
      shot: "estimate",
      points: [
        ["材料は原価表から選ぶ", "仕入先の単価表(CSV)を取り込んだ原価表から、品目を選ぶだけです。仕入単価を手で打つ必要はありません。"],
        ["人工・経費も同じ表に積む", "人工は 単価 × 数量、現場経費は 日数 × 単価で積み上げます。"],
        ["原価と粗利を見ながら決める", "明細ごと・合計の原価と粗利率が出ます。目標の粗利率を入れておくと、目標まであといくらかも分かります。"],
        ["原価はお客様に渡らない", "原価と粗利が出るのは、この画面だけです。見積書・契約書には載らず、この画面は印刷もできません。"],
      ],
    }),
  );

  // 5. 受注
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 1,
      title: "見積の積算を引き継いで、実行予算にします",
      shot: "budget",
      points: [
        ["打ち直しはありません", "受注した見積の明細(材料・人工・経費)を、そのまま実行予算に引き継ぎます。"],
        ["見積時と実行予算を並べる", "見積時の数字は残したまま、横に実行予算を作ります。費目ごとの差額も出ます。"],
        ["変えた所と理由が残る", "人工の見直しや仕入単価の改定など、変えた行に理由を一言残せます。"],
        ["版として確定する", "「第 1 版」として確定します。確定した版は変えられず、見直すときは次の版を作るので、前の版と比べられます。"],
      ],
    }),
  );

  // 6. 施工: 予実
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 2,
      title: "発生済みと残りの見込みを足して、完成時の粗利を今見ます",
      shot: "actuals",
      points: [
        ["発生済みは自動で集まる", "労務費は日報の作業時間から、材料費・外注費・リース代は仕入の請求から、経費は領収書から集計します。"],
        ["入れるのは「残りの見込み」だけ", "担当の方が、費目ごとに、これから掛かりそうな金額を入れます。"],
        ["完成時の粗利が、途中で分かる", "発生済み + 残りの見込みで、完成時の予想原価と予想粗利を出します。"],
        ["予算を超えそうな費目が分かる", "実行予算との差を、色と + − の文字で示します。工事の途中で手を打てます。"],
      ],
      note: "時給が登録されていない方の労務費は、実行予算の労務単価の平均で概算し、画面に「概算」と表示します。",
    }),
  );

  // 7. 施工: 追加工事
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 2,
      title: "追加工事・仕様変更は、追加原価と追加請求額を対で残します",
      shot: "changes",
      points: [
        ["1 行に、原価と請求を並べる", "追加でかかる原価と、追加で請求する額を 1 行に並べ、差額を出します。"],
        ["請求もれに気づける", "請求額がまだ決まっていない行は、赤と「未定」の文字で残ります。件数は画面の上にも出ます。"],
        ["元請けとの合意状況を残す", "協議中 / 合意済み / 請求しない(自社負担)を選び、誰といつ話したかをメモに残せます。"],
        ["合意した分は売上に入る", "合意済みの追加請求は、予実と完工の比較で、売上に足して粗利を出します。"],
      ],
    }),
  );

  // 8. 完工: 粗利率の動き
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 3,
      title: "最終原価を確定し、粗利率がどの段階で動いたかを見ます",
      shot: "completion",
      points: [
        ["最終原価と実績粗利を確定", "工事が終わったら、最終原価を確定します。売上は、受注金額に合意済みの追加請求を足した額です。"],
        ["4 つの時点の粗利率を並べる", "見積時 → 実行予算 → 施工中の見込み → 実績 を横に並べ、前の段階から何ポイント動いたかを出します。"],
        ["確定した数字は動かない", "確定のあとに日報や請求が増えても、確定した数字は変わりません。増えたときは、画面でお知らせします。"],
      ],
    }),
  );

  // 9. 完工: 4 時点の表
  n += 1;
  out.push(
    screenSlide({
      pageNo: n,
      stage: 3,
      title: "費目ごとに 4 つの時点を並べ、差が出た所を拾います",
      shot: "completion-table",
      points: [
        ["費目ごとの 4 時点の比較", "労務費・外注費・材料費・諸経費ごとに、見積時・実行予算・施工中の見込み・実績を 1 つの表に並べます。"],
        ["差が出た所が、大きい順に出る", "実績と実行予算の差を費目ごとに出し、差の大きい順に並べます。"],
        ["振り返りを残す", "どこで差が出たか、次の見積に生かすことを、メモとして残せます。"],
      ],
      note: "この工事では、労務費が予算を 45,000 円超え、予算に無かった外注費が 38,000 円かかったことが分かります。",
    }),
  );

  // 10. 安心して使うために
  n += 1;
  const safe = [
    ["原価を見られる人を限る", "原価・粗利の画面を開けるのは、事務と管理者の方だけです。現場の作業員の画面には出ません。"],
    ["原価は紙に出ない", "原価を含む画面は印刷できません。お客様に渡す見積書・契約書には、原価と粗利は載りません。"],
    ["変更の記録が残る", "実行予算の確定、見込みの保存、台帳の追加・修正・削除、最終原価の確定と取り消しは、誰がいつ行ったかを記録します。"],
    ["2 回押しても、2 重にならない", "保存や確定を続けて押しても、同じ内容が 2 回入ることはありません。"],
  ];
  const source = [
    ["労務費", "現場の日報(スマホ)", "作業時間 × 時給"],
    ["外注費", "仕入の請求(協力会社)", "請求額"],
    ["材料費", "仕入の請求(材料)", "請求額"],
    ["諸経費", "仕入の請求(リース・雑費)、領収書", "請求額・領収額"],
  ];
  out.push(
    frame(
      `<header><span class="tag">しくみ</span><h2>現場の入力は増やさず、原価は安全に扱います</h2></header>
       <div class="two">
         <div>
           <h3 class="sub">原価は、ふだんの入力から自動で集まります</h3>
           <table class="src"><thead><tr><th>費目</th><th>元になる入力</th><th>数え方</th></tr></thead>
             <tbody>${source.map(([a, b, c]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join("")}</tbody></table>
           <p class="aside left">差し戻された日報と、精算が却下された領収書は、原価に入りません。</p>
         </div>
         <div>
           <h3 class="sub">原価を安全に扱うための決まり</h3>
           <ul class="safe">${safe.map(([h, t]) => `<li><b>${esc(h)}</b><span>${esc(t)}</span></li>`).join("")}</ul>
         </div>
       </div>`,
      { pageNo: n },
    ),
  );

  // 11. これから
  n += 1;
  const later = [
    ["見積の外注費の欄・費目ごとの目標粗利率", "見積の明細に外注費(協力会社への発注予定額)の欄を足し、費目ごとに目標の粗利率を入れられるようにします。", "協力会社の一覧"],
    ["工種ごとの過去の実績を、次の見積に使う", "完工した工事の実績から「次の見積に使う」ものを選び、同じ工種の見積で参考に出します。", "工種の分け方"],
    ["協力会社ごとの発注額・支払済み・支払予定", "外注費を協力会社ごとに並べ、発注額と支払いの状況を見られるようにします。", "協力会社の一覧"],
    ["労務費を、概算ではなく実際の単価で", "いまは時給が登録されていない方が多く、労務費が概算になっています。", "人別の労務単価(時給)"],
  ];
  out.push(
    frame(
      `<header><span class="tag">これから</span><h2>これから対応するものと、教えていただきたいこと</h2></header>
       <table class="req later-t">
         <thead><tr><th>これから対応するもの</th><th>内容</th><th>教えていただきたいこと</th></tr></thead>
         <tbody>${later.map(([a, b, c]) => `<tr><th class="l">${esc(a)}</th><td>${esc(b)}</td><td class="ask">${esc(c)}</td></tr>`).join("")}</tbody>
       </table>
       <div class="callout"><b>まずは、体験版でお試しください。</b>本物の画面を、手順に沿って押しながら見られる体験版(HTML ファイル)をご用意しています。見積から完工の比較まで、46 の手順でひととおり確かめられます。</div>`,
      { pageNo: n },
    ),
  );
  return out;
}

const CSS = `
@page { size: 1280px 720px; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; }
body { font-family: "BIZ UDPGothic", "Yu Gothic UI", "Yu Gothic", "Meiryo", sans-serif; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.slide { position: relative; width: 1280px; height: 720px; padding: 34px 48px 44px; overflow: hidden; page-break-after: always; break-after: page; background: #fff; }
.slide:last-child { page-break-after: auto; break-after: auto; }
.slide.plain { background: #14294a; color: #fff; padding: 0; }
header { display: flex; align-items: center; gap: 18px; margin-bottom: 20px; }
h2 { font-size: 25px; font-weight: 800; line-height: 1.3; }
.tag { display: inline-block; white-space: nowrap; border-radius: 999px; background: #e3ecf8; color: #1a3a6a; font-weight: 800; font-size: 15px; padding: 7px 18px; }
.tag.sm { font-size: 12px; padding: 4px 12px; }
footer { position: absolute; left: 48px; right: 48px; bottom: 14px; display: flex; justify-content: space-between; gap: 16px; font-size: 10px; color: #64748b; }
.cols { display: grid; grid-template-columns: 770px 1fr; gap: 30px; align-items: start; }
figure { border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; box-shadow: 0 6px 18px rgba(15, 23, 42, .10); background: #f8fafc; }
figure img { display: block; width: 100%; }
.points { list-style: none; display: flex; flex-direction: column; gap: 17px; }
.points li { display: flex; gap: 12px; }
.num { flex: 0 0 30px; height: 30px; border-radius: 50%; background: #1a3a6a; color: #fff; font-size: 14px; display: flex; align-items: center; justify-content: center; }
.points h3 { font-size: 16px; font-weight: 800; margin-bottom: 4px; }
.points p { font-size: 12.5px; line-height: 1.65; color: #334155; }
.aside { margin-top: 12px; font-size: 11.5px; line-height: 1.6; color: #475569; }
.aside.left { margin-top: 10px; }
.callout { margin-top: 18px; border: 1px solid #bcd0ea; background: #f1f6fd; border-radius: 10px; padding: 14px 18px; font-size: 13.5px; line-height: 1.7; color: #1e293b; }
.callout b { color: #1a3a6a; margin-right: 6px; }
/* 表紙 */
.cover { padding: 150px 96px 0; }
.cover .to { font-size: 19px; color: #cbd8ee; margin-bottom: 14px; }
.cover h1 { font-size: 46px; line-height: 1.3; font-weight: 800; letter-spacing: .01em; }
.cover .flow { display: flex; align-items: center; gap: 14px; margin: 44px 0 18px; }
.cover .flow span { border: 1px solid #5f7fb0; background: #20406f; border-radius: 10px; padding: 12px 30px; font-size: 18px; font-weight: 800; }
.cover .flow i { font-style: normal; color: #9fb5d8; font-size: 20px; }
.cover .lead { font-size: 16px; color: #e2e8f0; }
.cover .from { position: absolute; left: 96px; bottom: 74px; font-size: 15px; color: #e2e8f0; }
.cover .small { position: absolute; left: 96px; bottom: 40px; font-size: 11px; color: #9fb5d8; }
/* 表 */
table { width: 100%; border-collapse: collapse; }
.req th, .req td { border-bottom: 1px solid #e2e8f0; padding: 12px 12px; text-align: left; vertical-align: top; font-size: 13px; line-height: 1.6; }
.req thead th { background: #f1f5f9; font-size: 12px; color: #475569; font-weight: 800; padding: 9px 12px; }
.req tbody th { width: 110px; font-weight: 400; }
.req tbody th.l { width: 300px; font-weight: 800; font-size: 13.5px; }
.req .want { width: 230px; font-weight: 800; }
.req .later { width: 260px; color: #475569; font-size: 12px; }
.req .ask { width: 220px; font-weight: 800; color: #1a3a6a; }
.ok { display: inline-block; margin-right: 8px; border-radius: 4px; background: #dcf3e6; color: #0b6b3a; border: 1px solid #9fd8b8; font-size: 11px; font-weight: 800; padding: 1px 7px; }
.later-t th, .later-t td { padding: 15px 12px; }
/* 全体像 */
.stages { display: flex; align-items: stretch; gap: 10px; margin-top: 6px; }
.stages > i { font-style: normal; align-self: center; color: #94a3b8; font-size: 20px; }
.stage { flex: 1; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px 16px 14px; display: flex; flex-direction: column; }
.stage h3 { font-size: 16px; font-weight: 800; margin: 10px 0 6px; }
.stage p { font-size: 12px; line-height: 1.65; color: #334155; flex: 1; }
.stage strong { font-size: 34px; font-weight: 800; color: #1a3a6a; margin-top: 12px; font-variant-numeric: tabular-nums; }
.stage small { font-size: 11px; color: #64748b; }
/* しくみ */
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; }
.sub { font-size: 15px; font-weight: 800; color: #1a3a6a; margin-bottom: 10px; }
.src th, .src td { border-bottom: 1px solid #e2e8f0; padding: 11px 10px; text-align: left; font-size: 13px; }
.src thead th { background: #f1f5f9; font-size: 12px; color: #475569; }
.src tbody th { width: 90px; font-weight: 800; }
.safe { list-style: none; display: flex; flex-direction: column; gap: 12px; }
.safe li { border: 1px solid #e2e8f0; border-radius: 10px; padding: 11px 14px; }
.safe b { display: block; font-size: 14px; margin-bottom: 3px; }
.safe span { font-size: 12.5px; line-height: 1.6; color: #334155; }
/* 画面の写真が無いページは、字と余白を大きくして紙面を使い切る */
.stages { margin-top: 26px; }
.stage { padding: 26px 22px 24px; }
.stage h3 { font-size: 21px; margin: 16px 0 10px; }
.stage p { font-size: 14.5px; line-height: 1.75; }
.stage strong { font-size: 54px; margin-top: 26px; line-height: 1.1; }
.stage small { font-size: 13px; margin-top: 4px; }
.stages + .aside { margin-top: 24px; font-size: 13.5px; line-height: 1.8; }
.callout { margin-top: 28px; padding: 22px 26px; font-size: 16px; line-height: 1.8; }
.two { margin-top: 20px; gap: 44px; }
.sub { font-size: 18px; margin-bottom: 16px; }
.src th, .src td { padding: 21px 14px; font-size: 16px; }
.src thead th { font-size: 13.5px; padding: 13px 14px; }
.src tbody th { width: 110px; }
.aside.left { margin-top: 16px; font-size: 13.5px; }
.safe { gap: 16px; }
.safe li { padding: 18px 22px; }
.safe b { font-size: 17px; margin-bottom: 6px; }
.safe span { font-size: 14.5px; line-height: 1.7; }
.later-t { margin-top: 20px; }
.later-t th, .later-t td { padding-top: 24px !important; padding-bottom: 24px !important; font-size: 15px !important; line-height: 1.7; }
.later-t thead th { padding-top: 13px !important; padding-bottom: 13px !important; font-size: 13.5px !important; }
`;

// ====================== 実行 ======================
mkdirSync(OUT, { recursive: true });
if (!RENDER_ONLY) await capture();
for (const [name] of SCREENS) {
  if (!existsSync(join(SHOTS, `${name}.png`))) throw new Error(`写真がありません: ${name}(--render-only を外して撮ってください)`);
}
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>SAKURA OS 予実原価管理 機能のご紹介(さくら株式会社様)</title><style>${CSS}</style></head><body>${slides().join("")}</body></html>`;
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
