/**
 * デモ動画(record-demo.mjs)と体験版(build-tutorial.mjs)で共通に使うもの。
 * どちらも開発サーバーを Edge で自動操作する(Playwright。ブラウザはダウンロードしない)。
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:3111";
export const OUT = join(ROOT, "tools/demo/out");
export const SIZE = { width: 1280, height: 720 };
export const PHONE = { width: 390, height: 680 };
/** 基準日(デモデータと同じ)。手配表の週・見積の工期に使う */
export const BASE_DATE = process.env.DEMO_BASE_DATE ?? "2026-12-07";

export const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** "2026-12-08" → "12/8" */
export const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** ラベルの文字で入力欄を探す(ラベルに「(必須)」などが付いていても見つかるように) */
export const field = (page, text, tag = "input") => page.locator("label", { hasText: text }).first().locator(tag).first();

/**
 * どのページにも入れる下準備(addInitScript で使う)。
 *  - 開発サーバーの「N」マークを隠す
 *  - 手配表の「使い方」案内を自動で出さない(見る人は「? 使い方」から開ける)
 */
export const PREP = () => {
  try { localStorage.setItem("sakura-os:schedule-board-howto:v1", "1"); } catch {}
  // 動画・体験版にだけ映さないもの(本物の画面ではそのまま出る)
  //  - ホームの「時給が未設定のメンバーが N 名」の注意(取り込んだメンバーに時給が無いため)
  //  - 開発用のテストの客先・案件(「テスト顧客株式会社」「テスト現場(練習用)」)の行・選択肢
  const HIDE_ROWS_WITH = ["テスト現場", "テスト顧客"];
  const sweep = () => {
    for (const el of document.querySelectorAll('p[role="note"]')) {
      if (el.textContent.includes("時給が未設定")) el.style.display = "none";
    }
    for (const el of document.querySelectorAll("tr, li, option, a")) {
      if (el.style.display === "none") continue;
      const text = el.textContent;
      if (text.length > 300 || el.querySelector("tr, li")) continue; // 一覧全体などの大きな塊は隠さない
      if (HIDE_ROWS_WITH.some((t) => text.includes(t))) el.style.display = "none";
    }
  };
  const start = () => {
    if (document.getElementById("__demo_prep")) return;
    const style = document.createElement("style");
    style.id = "__demo_prep";
    style.textContent = "nextjs-portal{display:none!important}";
    document.documentElement.appendChild(style);
    sweep();
    new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", start);
  else start();
};

/**
 * ログインは録画・撮影しない別のタブで行う(ログイン画面はテスト用のボタンとパスワードの表示があり、映さないため)。
 * Cookie は同じ context で共有されるので、元のタブはそのあと開いた画面からログイン後になる。
 */
export async function signIn(page, label) {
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

/** 同じ画面の中にスマホの枠を出すページ(作業員のスマホの場面用)。左に見出しを出す */
export function phonePageHtml(src, { kicker, heading }) {
  return `<!doctype html><html lang="ja"><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;gap:48px;background:#eef2f6;font-family:'Yu Gothic UI',sans-serif">
    <div style="max-width:360px;color:#1f2937"><div style="font-size:15px;color:#64748b;margin-bottom:8px">${kicker}</div>
    <div style="font-size:28px;font-weight:800;line-height:1.4">${heading}</div></div>
    <div id="phone-shell" style="width:${PHONE.width}px;height:${PHONE.height}px;border:12px solid #111827;border-radius:36px;overflow:hidden;background:#fff;box-shadow:0 20px 40px rgba(0,0,0,.25)">
    <iframe id="phone" title="作業員のスマホ" src="${src}" style="width:100%;height:100%;border:0"></iframe></div></body></html>`;
}

/** スマホの提出後のホームは、まだ固定の見本の画面なので映さず、「提出しました」を出す(page.evaluate で使う) */
export const SHOW_PHONE_DONE = (detail) => {
  const frame = document.querySelector("#phone");
  const done = document.createElement("div");
  done.style.cssText = "height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#f8fafc;font-family:'Yu Gothic UI',sans-serif;color:#0f172a";
  done.innerHTML = `<div style="width:64px;height:64px;border-radius:50%;background:#dcfce7;display:flex;align-items:center;justify-content:center">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#15803d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
    <div style="font-size:20px;font-weight:800">日報を提出しました</div>
    <div style="font-size:14px;color:#475569"></div>`;
  done.lastElementChild.textContent = detail;
  frame.replaceWith(done);
};
