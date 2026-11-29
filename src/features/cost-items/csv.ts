/**
 * 原価表 CSV の読み取りと、いまの原価表との差分。純粋関数のみ(DB・React・ブラウザの機能に依存しない)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「1. 原価表取込」。
 * 列名は「品番・品名・規格・単位・仕入単価・分類・仕入先」を想定(デモに「推測」とある。実物が届いたら ALIAS を合わせる)。
 */

/** 一度に取り込める行数の上限(DB の関数 import_cost_items と同じ値) */
export const MAX_IMPORT_ROWS = 5000;
/** 読み込める CSV の大きさの上限(バイト) */
export const MAX_CSV_BYTES = 2 * 1024 * 1024;

export const DEFAULT_UNIT = "式";
export const DEFAULT_CATEGORY = "雑材";

export type CostField = "code" | "name" | "spec" | "unit" | "cost" | "category" | "supplier";

export const COST_FIELD_LABEL: Record<CostField, string> = {
  code: "品番",
  name: "品名",
  spec: "規格",
  unit: "単位",
  cost: "仕入単価",
  category: "分類",
  supplier: "仕入先",
};

/** 列名のゆれ。左にあるものほど優先。まず完全一致、無ければ「含む」で探す */
const ALIAS: Record<CostField, string[]> = {
  code: ["品番", "商品コード", "コード", "型番"],
  name: ["品名", "商品名", "名称", "品目"],
  spec: ["規格", "サイズ", "仕様", "呼び径"],
  unit: ["単位"],
  cost: ["仕入単価", "原価", "仕切価格", "納入単価", "単価"],
  category: ["分類", "カテゴリ", "区分", "品種"],
  supplier: ["仕入先", "メーカー", "取引先"],
};

/** 文字数の上限(DB の CHECK 制約と同じ) */
const MAX_LEN = { code: 80, name: 120, spec: 120, unit: 20, category: 40, supplier: 80 } as const;
const MAX_COST_YEN = 9_999_999_999;

/** 取り込む 1 行(DB の関数に渡す形) */
export type CostRow = {
  code: string;
  name: string;
  spec: string;
  unit: string;
  costYen: number;
  category: string;
  supplier: string;
};

export type BadRow = { line: number; reason: string };

export type ParsedCostCsv =
  | { ok: false; error: string }
  | {
      ok: true;
      /** CSV の見出し */
      header: string[];
      /** 項目 → 見出しの位置(見つからなければ null) */
      mapping: Record<CostField, number | null>;
      rows: CostRow[];
      /** 読めなかった行(CSV の行番号。見出しが 1 行目) */
      bad: BadRow[];
    };

/** CSV の文字列を、行 × 列の配列にする(ダブルクォート・改行入りの値・CRLF に対応。空行は捨てる) */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

function mapColumns(header: string[]): Record<CostField, number | null> {
  const mapping = {} as Record<CostField, number | null>;
  const used = new Set<number>();
  for (const key of Object.keys(ALIAS) as CostField[]) {
    let index = -1;
    for (const alias of ALIAS[key]) {
      index = header.findIndex((h, i) => !used.has(i) && h === alias);
      if (index >= 0) break;
    }
    if (index < 0) {
      for (const alias of ALIAS[key]) {
        index = header.findIndex((h, i) => !used.has(i) && h.includes(alias));
        if (index >= 0) break;
      }
    }
    mapping[key] = index >= 0 ? index : null;
    if (index >= 0) used.add(index);
  }
  return mapping;
}

/** "¥1,280 円" や全角数字 → 1280。数字として読めなければ NaN */
export function parseYen(raw: string): number {
  const s = raw
    // 全角の数字・ピリオド・カンマ(U+FF10〜FF19, U+FF0E, U+FF0C)を半角に
    .replace(/[０-９．，]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    // 円記号(半角 U+00A5・全角 U+FFE5)、バックスラッシュ、カンマ、「円」、空白を取り除く
    .replace(/[¥￥\\,円\s]/g, "");
  if (s === "" || !/^\d+(\.\d+)?$/.test(s)) return Number.NaN;
  return Number(s);
}

/**
 * 原価表 CSV を読み取る。
 * 読めない行(品名が空、単価が数字でない・0 以下、文字数が上限を超える、品番の重複)は取り込まず、bad に理由つきで返す。
 */
export function readCostCsv(text: string): ParsedCostCsv {
  const all = parseCsv(text);
  if (all.length < 2) return { ok: false, error: "データの行が見つかりませんでした。1 行目が見出し、2 行目からが材料になっているか確認してください。" };

  const header = all[0]!.map((h) => h.trim());
  const mapping = mapColumns(header);
  if (mapping.name === null || mapping.cost === null) {
    return {
      ok: false,
      error: `「品名」と「仕入単価」にあたる列が見つかりませんでした。CSV の見出し: ${header.join("、")}`,
    };
  }
  if (all.length - 1 > MAX_IMPORT_ROWS) {
    return { ok: false, error: `一度に取り込めるのは ${MAX_IMPORT_ROWS.toLocaleString("ja-JP")} 行までです(この CSV は ${(all.length - 1).toLocaleString("ja-JP")} 行)。分けて取り込んでください。` };
  }

  const rows: CostRow[] = [];
  const bad: BadRow[] = [];
  const seen = new Set<string>();
  all.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (key: CostField) => (mapping[key] !== null ? (r[mapping[key]!] ?? "").trim() : "");
    const name = get("name");
    const spec = get("spec");
    const costYen = Math.round(parseYen(get("cost")) * 100) / 100;
    const code = get("code") || `${name}${spec}`;
    const unit = get("unit") || DEFAULT_UNIT;
    const category = get("category") || DEFAULT_CATEGORY;
    const supplier = get("supplier");

    const fail = (reason: string) => bad.push({ line, reason });
    if (!name) return fail("品名が空です");
    if (!Number.isFinite(costYen)) return fail("仕入単価が数字ではありません");
    if (costYen <= 0) return fail("仕入単価が 0 以下です");
    if (costYen > MAX_COST_YEN) return fail("仕入単価が大きすぎます");
    const lengths: [string, string, number][] = [
      ["品番", code, MAX_LEN.code],
      ["品名", name, MAX_LEN.name],
      ["規格", spec, MAX_LEN.spec],
      ["単位", unit, MAX_LEN.unit],
      ["分類", category, MAX_LEN.category],
      ["仕入先", supplier, MAX_LEN.supplier],
    ];
    const tooLong = lengths.find(([, value, max]) => value.length > max);
    if (tooLong) return fail(`${tooLong[0]}が長すぎます(${tooLong[2]} 文字まで)`);
    if (seen.has(code)) return fail(`品番「${code}」が同じ CSV の中で重複しています`);
    seen.add(code);
    rows.push({ code, name, spec, unit, costYen, category, supplier });
  });

  if (rows.length === 0) return { ok: false, error: "取り込める行がありませんでした。品名と仕入単価が入っているか確認してください。" };
  return { ok: true, header, mapping, rows, bad };
}

export type CostChange = { row: CostRow; oldYen: number; changePct: number };

export type CostDiff = {
  /** 原価表にまだ無い材料 */
  added: CostRow[];
  /** 仕入単価が変わる材料 */
  changed: CostChange[];
  /** 単価も同じ材料(名前などは上書きされる) */
  unchangedCount: number;
};

/** いまの原価表(品番 → 仕入単価)と比べて、新規・単価の改定を分ける */
export function diffCostRows(rows: CostRow[], current: ReadonlyMap<string, number>): CostDiff {
  const added: CostRow[] = [];
  const changed: CostChange[] = [];
  let unchangedCount = 0;
  for (const row of rows) {
    const oldYen = current.get(row.code);
    if (oldYen === undefined) added.push(row);
    else if (oldYen !== row.costYen) changed.push({ row, oldYen, changePct: changeRatePct(oldYen, row.costYen) });
    else unchangedCount += 1;
  }
  return { added, changed, unchangedCount };
}

/** 単価の変わり方(%)。小数 1 桁 */
export function changeRatePct(oldYen: number, newYen: number): number {
  if (!(oldYen > 0)) return 0;
  return Math.round((newYen / oldYen - 1) * 1000) / 10;
}

export function formatChangePct(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

/** 文字コードを判定して文字列にする。UTF-8 として読めなければ Shift_JIS とみなす */
export function decodeCsvBytes(bytes: ArrayBuffer): { text: string; encoding: "UTF-8" | "Shift_JIS" } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    return { text: new TextDecoder("shift_jis").decode(bytes), encoding: "Shift_JIS" };
  }
}
