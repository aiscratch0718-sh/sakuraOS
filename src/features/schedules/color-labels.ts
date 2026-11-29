/**
 * 予定の色ラベル(30 色 + 名前)。
 *
 * クラフトバンクの色ラベルと同じ考え方(2026-11-29 に実画面を確認。docs/rebuild/CRAFTBANK-PARITY.md):
 *  - 色は 30 色で固定。番号(slot 1〜30)で表す
 *  - 名前は会社ごとに付け替えられる。付け替えていない番号は、ここにある初期の名前で表示する
 *  - 予定ごとに 1 つ選ぶ(選ばないこともできる)
 *
 * DB が持つのは「予定に付けた番号」(schedule_entries.color_slot)と
 * 「付け替えた名前」(schedule_color_labels)だけ。番号 → 色 の対応はこのファイルが唯一の定義。
 * ※ 番号と色の対応は、一度使い始めたら変えないこと(保存済みの予定の色が変わってしまう)。
 */

export const COLOR_LABEL_COUNT = 30;
/** 名前の最大文字数(DB の check と同じ) */
export const COLOR_LABEL_NAME_MAX = 20;

export type ColorLabelDef = {
  slot: number;
  /** 地の色 */
  color: string;
  /** 付け替える前の名前 */
  defaultName: string;
};

/** 番号順(= 選択肢の並び順) */
export const COLOR_LABELS: ColorLabelDef[] = [
  ["#fe8ec4", "ピンク"],
  ["#5f41b2", "パープル"],
  ["#fe7583", "コーラル"],
  ["#558fff", "ブルー"],
  ["#1c9d59", "グリーン"],
  ["#f12e6d", "ローズ"],
  ["#a97490", "モーブ"],
  ["#8ab10f", "黄緑"],
  ["#e4ab16", "からし"],
  ["#ec4e27", "朱"],
  ["#f19537", "オレンジ"],
  ["#e185ff", "ラベンダー"],
  ["#08b8dc", "シアン"],
  ["#8366f8", "バイオレット"],
  ["#3b2824", "ブラック"],
  ["#715d50", "ブラウン"],
  ["#ab1438", "ワイン"],
  ["#e0694e", "テラコッタ"],
  ["#dff81e", "フラッシュイエロー"],
  ["#6792ab", "ブルーグレイ"],
  ["#72b8aa", "ターコイズ"],
  ["#1871ac", "サーフブルー"],
  ["#5ebafd", "ライトブルー"],
  ["#4e6c54", "パイングリーン"],
  ["#7a6e49", "カーキ"],
  ["#656565", "グレイ"],
  ["#a17455", "キャメル"],
  ["#00d788", "ミント"],
  ["#ffe974", "イエロー"],
  ["#fda27e", "ピーチ"],
].map(([color, defaultName], i) => ({ slot: i + 1, color: color!, defaultName: defaultName! }));

/** 付け替えた名前(番号 → 名前)。付け替えていない番号は入っていない */
export type ColorLabelNames = Record<number, string>;

export function isColorSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= COLOR_LABEL_COUNT;
}

export function colorLabelDef(slot: number): ColorLabelDef | undefined {
  return COLOR_LABELS[slot - 1];
}

/** 表示する名前(付け替えた名前があればそれ、無ければ初期の名前) */
export function colorLabelName(slot: number, names: ColorLabelNames): string {
  return names[slot]?.trim() || colorLabelDef(slot)?.defaultName || "";
}

/**
 * 地の色に載せる文字の色。明るい色には濃い文字、暗い色には白い文字を選ぶ
 * (どちらの場合もコントラスト比 4.5:1 以上になる側を選ぶ)。
 */
export function readableTextColor(hex: string): "#ffffff" | "#1b1b1b" {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  const withWhite = 1.05 / (luminance + 0.05);
  const withDark = (luminance + 0.05) / (0.0116 + 0.05); // #1b1b1b の相対輝度は約 0.0116
  return withWhite >= withDark ? "#ffffff" : "#1b1b1b";
}
