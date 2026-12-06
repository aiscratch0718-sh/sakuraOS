/**
 * 原価表 CSV の見本(「どんな CSV を取り込むのか」を画面で見せるため)。
 *
 * 見本のファイルは `public/samples/genka-sample.csv`(お客様のデモ `sakura-demo.zip` の genka-sample.csv と同じ中身。
 * UTF-8・BOM 付き・38 品目)。画面の表に出す数行は、ここに同じ値を持たせている
 * (表示のためだけにファイルを読み込まないで済むように)。ファイルを差し替えたら、ここも合わせること。
 *
 * 列の構成はお客様のデモの「推測」。実物の原価表が届いたら、見本も合わせて差し替える。
 */

import type { CostField } from "./csv";

export const SAMPLE_CSV_PATH = "/samples/genka-sample.csv";
export const SAMPLE_CSV_DOWNLOAD_NAME = "原価表_見本.csv";
export const SAMPLE_CSV_ROW_COUNT = 38;

/** 見本の列の説明(画面の表の見出しに使う) */
export const SAMPLE_COLUMNS: { field: CostField; required: boolean; note: string }[] = [
  { field: "code", required: false, note: "同じ品番は上書き" },
  { field: "name", required: true, note: "必須" },
  { field: "spec", required: false, note: "サイズなど" },
  { field: "unit", required: false, note: "空なら「式」" },
  { field: "cost", required: true, note: "必須" },
  { field: "category", required: false, note: "空なら「雑材」" },
  { field: "supplier", required: false, note: "" },
];

/** 画面に出す見本の行(public/samples/genka-sample.csv から、分類ごとに 1 行ずつ選んだもの) */
export const SAMPLE_PREVIEW_ROWS: string[][] = [
  ["VP-020", "硬質塩ビ管 VP", "20A×4m", "本", "980", "配管材", "仙台管材"],
  ["PEX-13", "架橋ポリエチレン管 被覆付", "13A", "m", "260", "配管材", "みちのく設備商会"],
  ["DV-L50", "DV継手 90°エルボ", "50A", "個", "180", "継手", "仙台管材"],
  ["HO-20", "グラスウール保温筒", "20A×1m", "本", "420", "保温材", "みちのく設備商会"],
  ["BV-20", "ボールバルブ", "20A", "個", "2300", "バルブ", "みちのく設備商会"],
  ["WH-24", "ガス給湯器 オート", "24号", "台", "121000", "設備機器", "東北住設"],
];
