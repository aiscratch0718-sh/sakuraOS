/**
 * スマホの画面の説明資料(PDF)を作る: 作業員がスマホで日報を出し、現場リーダーがスマホで承認するまで。
 *
 *   node tools/demo/build-proposal-sp.mjs
 *
 * - 写真は、スマホ版の体験版(build-tutorial-sp.mjs)が撮ったものをそのまま使う。
 *   先に `node tools/demo/build-tutorial-sp.mjs` を流して tools/demo/out/tutorial-sp-data.json を作っておく。
 *   このファイルは写真を撮らない(本番のデータを読みも書きもしない)。
 * - 出力は tools/demo/out/sakura-os-sumaho.pdf(gitignore。さくら様あての資料なので、リポジトリには入れない)
 * - 文は、現場の方にも分かる言葉で書く(1 ページに 1 つのこと)。料金・納期は書かない。
 * - 体験版の手順を作り直して順番が変わったら、下の PAGES の step(体験版の手順の番号)を合わせること。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { OUT } from "./demo-lib.mjs";

const DATA = join(OUT, "tutorial-sp-data.json");
if (!existsSync(DATA)) throw new Error("写真がありません。先に node tools/demo/build-tutorial-sp.mjs を流してください");
const { steps } = JSON.parse(readFileSync(DATA, "utf8"));

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const FOOT_NOTE = "画面と数字は、すべて架空のデモ用の工事のものです。";
const STAGES = ["ホーム", "日報を書く", "提出する", "リーダーが承認"];

let pageNo = 0;
function frame(body, { plain = false, stage = null } = {}) {
  pageNo += 1;
  const crumbs =
    stage === null
      ? ""
      : `<ol class="crumbs" aria-label="いまの場面">${STAGES.map((s, i) => `<li class="${i === stage ? "now" : ""}">${i + 1}　${s}</li>`).join("")}</ol>`;
  return `<section class="slide${plain ? " plain" : ""}">${crumbs}${body}${
    plain ? "" : `<footer><span>SAKURA OS のご紹介(スマホの画面)</span><span>${FOOT_NOTE}</span><span>${pageNo}</span></footer>`
  }</section>`;
}
const head = (kicker, title, lead) =>
  `<header><p class="kicker">${esc(kicker)}</p><h2>${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}</header>`;

/**
 * スマホの写真 1 枚 + 説明。
 * step: 体験版の手順の番号(1 はじまり)。写真・番号の位置・押す所は、体験版のデータから取る。
 * points: 番号ごとの説明(体験版の「画面の見方」と同じ順)。press: 押す所の説明(あれば、オレンジの枠を出す)
 */
function phone({ step, no, title, text, points = [], press }) {
  const s = steps[step - 1];
  if (!s) throw new Error(`体験版に手順 ${step} がありません`);
  if (points.length > s.notes.length) throw new Error(`手順 ${step}: 説明が番号より多い`);
  const pins = s.notes
    .slice(0, points.length)
    .map((n, i) => {
      const top = n.h < 0.12 ? n.y + n.h / 2 : n.y + 0.03;
      const left = Math.max(5.5, n.x * 100 - 5.5);
      return `<i class="area" style="left:${(n.x * 100).toFixed(2)}%;top:${(n.y * 100).toFixed(2)}%;width:${(n.w * 100).toFixed(2)}%;height:${(n.h * 100).toFixed(2)}%"></i><b class="pin" style="left:${left.toFixed(2)}%;top:${(top * 100).toFixed(2)}%">${i + 1}</b>`;
    })
    .join("");
  const hot =
    press && s.box
      ? `<i class="hot" style="left:${(s.box.x * 100).toFixed(2)}%;top:${(s.box.y * 100).toFixed(2)}%;width:${(s.box.w * 100).toFixed(2)}%;height:${(s.box.h * 100).toFixed(2)}%"></i>`
      : "";
  const list = points.length
    ? `<ol class="pts">${points.map((p, i) => `<li><b>${i + 1}</b><span>${esc(p)}</span></li>`).join("")}</ol>`
    : "";
  return `<div class="panel">
    <figure class="phone"><div class="phone-in"><img src="${s.img}" alt="">${hot}${pins}</div></figure>
    <div class="panel-text">
      <p class="step-no">${esc(no)}</p>
      <h3>${esc(title)}</h3>
      <p class="txt">${text}</p>
      ${list}
      ${press ? `<p class="press"><i class="sw"></i><span>${esc(press)}</span></p>` : ""}
    </div>
  </div>`;
}
const pair = ({ stage, kicker, title, lead, a, b }) =>
  frame(`${head(kicker, title, lead)}<div class="pair">${phone(a)}<i class="next">→</i>${phone(b)}</div>`, { stage });

// ====================== 文面 ======================
function slides() {
  pageNo = 0;
  const out = [];

  // 1. 表紙
  out.push(
    frame(
      `<div class="cover">
         <p class="to">さくら株式会社 御中</p>
         <p class="what">SAKURA OS のご紹介　スマホの画面と、スマホでの日報の出し方</p>
         <h1>現場で入れるのは、<br>スマホの日報だけです</h1>
         <p class="lead">現場と作業を選んで、時間を決めて、出す。<br>出した日報は、その場で事務所に届きます。</p>
         <p class="from">2026 年 12 月　株式会社 AIscratch</p>
       </div>`,
      { plain: true },
    ),
  );

  // 2. 全体の流れ
  const flow = [
    ["ホームを開く", "作業員", "スマホでログインすると、今日の現場と、日報のボタンが出ます。"],
    ["日報を書く", "作業員", "現場・作業の種類・時間を選びます。文字を打つのは、書きたいときのメモだけです。"],
    ["提出する", "作業員", "合計の時間を確かめて出します。出した内容は、その場で事務所に届きます。"],
    ["承認する", "現場リーダー", "8 時間を超えた日報だけ、現場リーダーがスマホで確かめて承認します。"],
  ];
  out.push(
    frame(
      `${head("この資料でお伝えすること", "スマホでの日報は、4 つの場面で終わります", "作業員の方がスマホで日報を出し、現場リーダーの方が承認するまでを、実際の画面の写真でご紹介します。")}
       <div class="flow">
         ${flow
           .map(
             ([h, who, d], i) =>
               `<div class="flow-card"><b class="flow-no">${i + 1}</b><h3>${esc(h)}</h3><p class="who">${esc(who)}</p><p class="d">${esc(d)}</p></div>${
                 i < flow.length - 1 ? '<i class="flow-arrow">→</i>' : ""
               }`,
           )
           .join("")}
       </div>
       <p class="foot-msg">この資料の画面は、同じ内容を「体験版(スマホ)」でも、順に押しながら確かめられます。</p>`,
    ),
  );

  // 3. ホーム → 日報の画面
  out.push(
    pair({
      stage: 0,
      kicker: "1　ホーム",
      title: "スマホを開くと、今日の現場と日報のボタンが出ます",
      a: {
        step: 1,
        no: "作業員のスマホ",
        title: "ホーム",
        text: "ログインすると、この画面が出ます。ボタンは、手袋をしたままでも押しやすい大きさです。",
        points: ["今日の現場。工事の名前・場所・工期の終わり", "下のメニュー。ホーム・日報・プロフィールを切り替えます"],
        press: "日報のボタン(REPORT3)を押すと、右の画面に進みます",
      },
      b: {
        step: 2,
        no: "日報を書く画面",
        title: "入れるのは 3 つだけ",
        text: "現場・作業の種類・時間の 3 つを入れます。現場は、いま工事中の現場の一覧から選びます。",
        points: ["作業日。今日の日付がはじめから入っています"],
        press: "「現場」を押して、一覧から選びます",
      },
    }),
  );

  // 4. 作業の種類と時間
  out.push(
    pair({
      stage: 1,
      kicker: "2　日報を書く",
      title: "作業は一覧から選ぶだけ。時間は、つまみを動かすだけ",
      a: {
        step: 3,
        no: "作業の種類",
        title: "大 → 中 → 小 の順に選ぶ",
        text: "選べるのは、会社で決めた作業だけです。人によって書き方が変わらないので、あとの集計にそのまま使えます。",
        points: ["選んだ現場が入りました"],
        press: "「大分類」を選ぶと、その中の作業だけが次の欄に出ます",
      },
      b: {
        step: 5,
        no: "作業時間",
        title: "つまみを左右に動かす",
        text: "時間は 30 分きざみで、つまみを動かして入れます。数字を打つ必要はありません。",
        points: ["選んだ作業(配管 → 冷却水 → 配管施工)"],
        press: "つまみを動かして、時間を決めます",
      },
    }),
  );

  // 5. メモ・写真と、2 つめの作業
  out.push(
    pair({
      stage: 1,
      kicker: "2　日報を書く",
      title: "メモと写真は付けたいときだけ。作業が 2 つある日は、行を足します",
      a: {
        step: 6,
        no: "メモと写真(任意)",
        title: "何も付けなくても出せます",
        text: "写真は、ボタンを押すとスマホのカメラが開きます。撮った場所(GPS)と時刻も一緒に残ります。",
        points: ["作業時間(8 時間)", "メモ。伝えたいことがあるときだけ", "現場の写真。撮った場所と時刻も残ります"],
      },
      b: {
        step: 8,
        no: "2 つめの作業",
        title: "「もう1行追加」で足す",
        text: "同じ日に別の作業もしたときは、行を足して、作業ごとに時間を分けて入れます。入れ方は 1 行目と同じです。",
        points: ["2 つめの作業の種類(保温)", "2 つめの作業の時間(1.5 時間)"],
      },
    }),
  );

  // 6. 提出
  out.push(
    pair({
      stage: 2,
      kicker: "3　提出する",
      title: "合計を確かめて出すと、その場で事務所に届きます",
      a: {
        step: 9,
        no: "出す前",
        title: "合計の時間が下に出る",
        text: "8 時間を超えた日は、現場リーダーの承認が要ることが、出す前に分かります。",
        points: ["その日の合計(8 + 1.5 = 9.5 時間)と、8 時間を超えたお知らせ"],
        press: "「提出する」を押します",
      },
      b: {
        step: 10,
        no: "出したあと",
        title: "出した内容が、そのまま出る",
        text: "この時点で、事務所のパソコンにも届いています。紙の日報を集めて打ち直す手間はありません。",
        points: ["提出できたことのお知らせ", "いまの状態。8 時間以内なら「提出済」、超えると「要承認」", "出した内容"],
      },
    }),
  );

  // 7. リーダー: 承認メニューと一覧
  out.push(
    pair({
      stage: 3,
      kicker: "4　リーダーが承認",
      title: "現場リーダーのスマホには、「承認」のメニューが出ます",
      a: {
        step: 11,
        no: "現場リーダーのスマホ",
        title: "下のメニューに「承認」",
        text: "現場リーダー・事務・管理者の方にだけ出ます。作業員の方のスマホには出ません。",
        points: ["「承認」のメニュー"],
        press: "「承認」を押します",
      },
      b: {
        step: 12,
        no: "承認待ちの一覧",
        title: "8 時間を超えた日報が並ぶ",
        text: "だれの、どの現場の日報かが一目で分かります。この一覧から、そのまま承認・差戻しもできます。",
        points: ["いまスマホから出した日報"],
        press: "「詳細」を押すと、中身を確かめられます",
      },
    }),
  );

  // 8. リーダー: 承認
  out.push(
    pair({
      stage: 3,
      kicker: "4　リーダーが承認",
      title: "中身を確かめて、「承認する」を押すだけです",
      a: {
        step: 13,
        no: "日報の中身",
        title: "作業の行と時間を確かめる",
        text: "おかしいときは「差戻し」で、理由を付けて作業員に戻せます。電話で確かめ合う手間が減ります。",
        points: ["この日の合計時間"],
        press: "問題がなければ「承認する」を押します",
      },
      b: {
        step: 14,
        no: "承認したあと",
        title: "状態が「承認済」になる",
        text: "下に、承認した日時が出ます。だれが承認したかも、記録に残ります。",
        points: ["いまの状態"],
      },
    }),
  );

  // 9. 出した日報が、事務所でどう使われるか
  const uses = [
    ["スマホの日報", "現場・作業の種類・時間", "日報の一覧", "事務所のパソコンで、だれが・どの現場で・何時間かをすぐ見られます"],
    ["日報の時間", "作業員ごとの時間 × 単価", "工事ごとの労務費", "打ち直さなくても、工事ごとの原価に自動で入ります"],
    ["工事ごとの労務費", "材料費・外注費と合わせて", "施工中の予実・完工の比較", "工事の途中で「このままいくと、いくら残るか」が分かります"],
  ];
  out.push(
    frame(
      `${head("出した日報の使われ方", "スマホの日報が、そのまま工事ごとの原価になります", "現場で入れた時間は、事務所で打ち直すことなく、工事ごとの原価と粗利の管理に使われます。")}
       <div class="src-head"><span>もとになるもの</span><span></span><span>事務所のパソコンで見えるもの</span></div>
       ${uses
         .map(
           ([a, a2, b, b2]) =>
             `<div class="src-row"><div class="src-in"><h3>${esc(a)}</h3><p>${esc(a2)}</p></div><i>→</i><div class="src-out"><h3>${esc(b)}</h3><p>${esc(b2)}</p></div></div>`,
         )
         .join("")}`,
    ),
  );

  // 10. いま使えるもの・見本のもの
  const now = [
    ["日報を書いて出す", "現場・作業・時間を選んで提出。メモと写真(場所・時刻つき)も付けられます"],
    ["出した日報を見る", "出した内容と、いまの状態(提出済・要承認・承認済・差戻し)を確かめられます"],
    ["承認・差戻し(現場リーダー)", "8 時間を超えた日報を、スマホで確かめて承認。理由を付けて戻すこともできます"],
  ];
  const sample = [
    ["出勤・退勤のボタン", "ホームにボタンはありますが、まだ記録にはつながっていません"],
    ["今日のタスク・お知らせ", "ホームに出ているのは、見本の内容です"],
  ];
  const li = ([h, d]) => `<li><h3>${esc(h)}</h3><p>${esc(d)}</p></li>`;
  out.push(
    frame(
      `${head("スマホでできること", "いま使えるものと、見本の表示のもの", "スマホは、アプリを入れなくても、ブラウザ(Chrome や Safari)で開いて使えます。")}
       <div class="cols">
         <div class="col ok"><p class="col-h"><span class="st ok">使えます</span></p><ul>${now.map(li).join("")}</ul></div>
         <div class="col part"><p class="col-h"><span class="st part">見本の表示</span></p><ul>${sample.map(li).join("")}</ul>
           <p class="col-note">見本のものは、ご要望をうかがってから、本物の記録につなぎます。</p></div>
       </div>`,
    ),
  );

  // 11. お願い
  const asks = [
    ["作業の種類(大・中・小)は、実際の作業に合っていますか", "いまは仮の分類です。さくら様の作業の呼び方に合わせて作り直します。"],
    ["「8 時間を超えたら承認」の決まりは、このままでよいですか", "時間の線引きや、だれが承認するかは、会社の決まりに合わせて変えられます。"],
    ["現場で、ためしに使っていただける方はいらっしゃいますか", "1 つの現場で数日使っていただくと、押しにくい所・足りない所が分かります。"],
  ];
  out.push(
    frame(
      `${head("お願い", "次の 3 つを、教えてください", "スマホの画面は、現場で実際に使う方の声で直していきます。")}
       <ol class="ask">${asks.map(([h, d], i) => `<li><b>${i + 1}</b><div><h3>${esc(h)}</h3><p>${esc(d)}</p></div></li>`).join("")}</ol>
       <div class="try"><h3>体験版(スマホ)もご用意しています</h3><p>この資料と同じ流れを、画面の写真を順に押しながら確かめられます(sakura-os-taiken-sp.html を、パソコンのブラウザで開くだけです)。</p></div>`,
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
h2 { font-size: 30px; font-weight: 800; line-height: 1.35; letter-spacing: .01em; }
header .lead { margin-top: 8px; font-size: 16.5px; line-height: 1.65; color: #334155; max-width: 1100px; }
.foot-msg { position: absolute; left: 50px; right: 50px; bottom: 52px; background: #eff6ff; border-left: 6px solid #1d4ed8; border-radius: 6px; padding: 13px 18px; font-size: 16px; line-height: 1.65; font-weight: 700; color: #1e3a8a; }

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

/* 流れ */
.flow { display: flex; align-items: stretch; gap: 8px; margin-top: 76px; }
.flow-card { flex: 1; border: 2px solid #cbd5e1; border-radius: 14px; padding: 34px 20px 28px; position: relative; }
.flow-no { position: absolute; left: 16px; top: -16px; width: 32px; height: 32px; border-radius: 50%; background: #1d4ed8; color: #fff; font-weight: 800; font-size: 16px; display: flex; align-items: center; justify-content: center; }
.flow-card h3 { font-size: 25px; font-weight: 800; color: #1e3a8a; }
.flow-card .who { display: inline-block; margin-top: 10px; font-size: 13px; font-weight: 800; color: #475569; background: #f1f5f9; border-radius: 99px; padding: 3px 12px; }
.flow-card .d { margin-top: 16px; font-size: 16px; line-height: 1.75; color: #334155; }
.flow-arrow { font-style: normal; align-self: center; font-size: 24px; color: #94a3b8; font-weight: 800; }

/* スマホの写真 2 枚 */
.pair { display: flex; align-items: flex-start; gap: 14px; margin-top: 2px; }
.pair .next { flex: none; align-self: center; font-style: normal; font-size: 26px; font-weight: 800; color: #94a3b8; }
.panel { flex: 1; display: flex; gap: 20px; align-items: flex-start; min-width: 0; }
.phone { flex: none; width: 272px; border: 8px solid #111827; border-radius: 26px; background: #111827; box-shadow: 0 6px 20px rgba(15, 23, 42, .2); }
.phone-in { position: relative; border-radius: 18px; overflow: hidden; background: #fff; }
.phone-in img { display: block; width: 100%; height: auto; }
.area { position: absolute; border: 2px dashed #1d4ed8; border-radius: 5px; }
.hot { position: absolute; border: 3.5px solid #f59e0b; border-radius: 8px; box-shadow: 0 0 0 4px rgba(245, 158, 11, .3); }
.pin { position: absolute; transform: translate(-50%, -50%); width: 24px; height: 24px; border-radius: 50%; background: #1d4ed8; color: #fff; border: 2px solid #fff; box-shadow: 0 2px 5px rgba(0, 0, 0, .4); font-size: 13.5px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.panel-text { flex: 1; min-width: 0; padding-top: 6px; }
.step-no { display: inline-block; font-size: 12.5px; font-weight: 800; color: #1e3a8a; background: #dbeafe; border-radius: 99px; padding: 3px 12px; }
.panel-text h3 { margin-top: 10px; font-size: 21px; font-weight: 800; line-height: 1.45; }
.panel-text .txt { margin-top: 8px; font-size: 15px; line-height: 1.75; color: #334155; }
.pts { list-style: none; margin-top: 14px; display: flex; flex-direction: column; gap: 9px; }
.pts li { display: flex; gap: 9px; font-size: 14.5px; line-height: 1.6; color: #0f172a; }
.pts b { flex: none; width: 23px; height: 23px; border-radius: 50%; background: #1d4ed8; color: #fff; font-size: 13px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
.press { margin-top: 14px; display: flex; gap: 9px; align-items: flex-start; background: #fffbeb; border: 2px solid #f59e0b; border-radius: 8px; padding: 9px 11px; font-size: 14.5px; line-height: 1.6; font-weight: 800; color: #111827; }
.press .sw { flex: none; width: 20px; height: 14px; margin-top: 4px; border: 3px solid #f59e0b; border-radius: 4px; }

/* 使われ方 */
.src-head, .src-row { display: grid; grid-template-columns: 1fr 90px 1.25fr; align-items: stretch; }
.src-head { font-size: 13.5px; font-weight: 800; color: #64748b; margin-bottom: 6px; margin-top: 10px; }
.src-row { margin-bottom: 16px; }
.src-in, .src-out { border-radius: 12px; padding: 22px 24px; }
.src-in { background: #f1f5f9; }
.src-out { background: #1e3a8a; color: #fff; }
.src-row h3 { font-size: 22px; font-weight: 800; }
.src-row p { font-size: 15.5px; margin-top: 5px; line-height: 1.6; opacity: .92; }
.src-row i { font-style: normal; text-align: center; align-self: center; font-size: 26px; font-weight: 800; color: #1d4ed8; line-height: 1; }

/* 使える・見本 */
.cols { display: grid; grid-template-columns: 1.25fr 1fr; gap: 22px; margin-top: 10px; }
.col { border: 2px solid #cbd5e1; border-radius: 14px; padding: 20px 24px 22px; }
.col-h { margin-bottom: 6px; }
.st { display: inline-block; font-size: 14px; font-weight: 800; border-radius: 99px; padding: 4px 14px; }
.st.ok { color: #166534; background: #dcfce7; }
.st.part { color: #92400e; background: #fef3c7; }
.col ul { list-style: none; }
.col li { padding: 14px 0; border-top: 1px solid #e2e8f0; }
.col li:first-child { border-top: 0; }
.col h3 { font-size: 20px; font-weight: 800; color: #1e3a8a; }
.col li p { margin-top: 4px; font-size: 15.5px; line-height: 1.65; color: #334155; }
.col-note { margin-top: 10px; font-size: 14.5px; line-height: 1.65; font-weight: 700; color: #92400e; }

/* お願い */
.ask { list-style: none; display: flex; flex-direction: column; gap: 14px; margin-top: 6px; }
.ask li { display: flex; gap: 18px; align-items: center; border: 2px solid #cbd5e1; border-radius: 12px; padding: 18px 26px; }
.ask li > b { flex: none; width: 42px; height: 42px; border-radius: 50%; background: #1d4ed8; color: #fff; font-size: 21px; display: flex; align-items: center; justify-content: center; }
.ask h3 { font-size: 21px; font-weight: 800; }
.ask p { margin-top: 5px; font-size: 15.5px; line-height: 1.65; color: #334155; }
.try { position: absolute; left: 50px; right: 50px; bottom: 52px; background: #1e3a8a; color: #fff; border-radius: 12px; padding: 16px 24px; }
.try h3 { font-size: 20px; font-weight: 800; }
.try p { margin-top: 4px; font-size: 15px; line-height: 1.7; color: #dbeafe; }
`;

// ====================== 実行 ======================
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>SAKURA OS スマホの画面と日報の出し方(さくら株式会社様)</title><style>${CSS}</style></head><body>${slides().join("")}</body></html>`;
const htmlPath = join(OUT, "sakura-os-sumaho.html");
const pdfPath = join(OUT, "sakura-os-sumaho.pdf");
writeFileSync(htmlPath, html);
{
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  await page.goto(`file:///${htmlPath.replace(/\\/g, "/")}`, { waitUntil: "load" });
  await page.pdf({ path: pdfPath, width: "1280px", height: "720px", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } });
  await browser.close();
}
console.log(`スマホの資料: ${pdfPath}(${pageNo} ページ)`);
