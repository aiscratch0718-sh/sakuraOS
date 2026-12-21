/**
 * 工場の作業日報 — 見本の一覧(工程・工番・よく使う行)。
 *
 * 見本の画面(/sp/factory-report)だけで使う。本物にするときは、このファイルを消して
 * マスタ(工程・工番・作業者コード)をデータベースから読む。
 *
 *  - 工程: 紙の用紙「作業日報(製造部)」v3 の下に載っている一覧そのまま(100 番台 13 個と 901)。
 *          200 番台は「掲示の一覧」とあり用紙に載っていないので、ここには無い
 *  - 工番: 用紙の記入例に出てくる番号(S-101・S-087)と、見本として足した 1 つ。品名は架空
 *  - 原単位(標準時間)・単価・等級: **見本の数字**。お客様のエクセル(工程別原価管理表)の値は、
 *          このリポジトリに入れない(公開のリポジトリのため)。本物にするときはデータベースから読む
 */
import type { WorkCategory } from "./timeline";

export type Process = {
  no: number;
  name: string;
  unit: string;
  /** 原単位(分/単位)。見本の数字 */
  stdMinutes: number;
  /** 番号がまだ決まっていない(資料に番号がなく、仮に置いたもの) */
  tentative?: boolean;
};

export const SAMPLE_PROCESSES: Process[] = [
  { no: 101, name: "切断寸法出し", unit: "切断箇所", stdMinutes: 5 },
  { no: 102, name: "切断", unit: "切断箇所", stdMinutes: 5 },
  { no: 103, name: "穴あけ", unit: "箇所", stdMinutes: 10 },
  { no: 104, name: "切り欠き", unit: "箇所", stdMinutes: 12 },
  { no: 105, name: "一次組み", unit: "溶接口", stdMinutes: 15 },
  { no: 106, name: "一次溶接", unit: "DB", stdMinutes: 3 },
  { no: 107, name: "二次組み", unit: "溶接口", stdMinutes: 18 },
  { no: 108, name: "二次溶接", unit: "DB", stdMinutes: 5 },
  { no: 109, name: "寸法形状検査", unit: "本", stdMinutes: 25 },
  { no: 110, name: "気密テスト", unit: "系統", stdMinutes: 60 },
  { no: 111, name: "酸洗い・塗装", unit: "㎡", stdMinutes: 30 },
  { no: 112, name: "養生合番書き込み", unit: "本", stdMinutes: 12 },
  { no: 113, name: "積み込み出荷", unit: "回", stdMinutes: 120 },
  { no: 901, name: "工場間の移動", unit: "回", stdMinutes: 30 },
  // 手順書は「ヤード作業は必ず記録(900 番台)」とするが、番号は資料にない。902 は仮
  { no: 902, name: "ヤード作業", unit: "回", stdMinutes: 30, tentative: true },
];

/** 見本の作業者(コード・表示名・等級・単価)。実在の方ではない */
export type SampleWorker = { code: string; name: string; grade: string; rateYen: number };

/** 自分で入れるときの、自分の分(表示名はログインした人の名前に差し替える) */
export const SAMPLE_SELF: Omit<SampleWorker, "name"> = { code: "W00", grade: "見習い", rateYen: 5000 };

/** リーダーが代わりに入れるときの、班のメンバー(見本) */
export const SAMPLE_MEMBERS: SampleWorker[] = [
  { code: "W01", name: "作業者 A", grade: "見習い", rateYen: 5000 },
  { code: "W02", name: "作業者 B", grade: "若葉マーク", rateYen: 4000 },
  { code: "W03", name: "作業者 C", grade: "独り立ち", rateYen: 6000 },
  { code: "W04", name: "作業者 D", grade: "職人", rateYen: 7000 },
];

/** メモによく書く言葉。押すだけで入る(文字を打たなくて済むように) */
export const MEMO_PRESETS: string[] = ["材料待ち", "図面待ち", "指示待ち", "溶接の補修", "寸法の修正", "別現場の応援"];

/** 工番が分からないときに選ぶ現場(手順書: 工番を空欄にし、メモに現場名を書く) */
export const SAMPLE_SITES: string[] = ["第一工場", "第二工場", "仙台ヤード"];

/** 900 番台(その他)は、工番を空欄にする決まり */
export function needsJobNo(processNo: number): boolean {
  return processNo < 900;
}

export type Job = { no: string; label: string };

export const SAMPLE_JOBS: Job[] = [
  { no: "S-101", label: "見本の製作物 A" },
  { no: "S-087", label: "見本の製作物 B" },
  { no: "S-112", label: "見本の製作物 C" },
];

/** 1 回押すだけで 1 行入る、工番の付かない行 */
export type QuickRow = {
  key: string;
  label: string;
  content: string;
  category: Extract<WorkCategory, "indirect" | "break" | "waiting">;
  /** 長さ(分) */
  minutes: number;
};

export const QUICK_ROWS: QuickRow[] = [
  { key: "lunch", label: "昼休憩", content: "昼休憩", category: "break", minutes: 60 },
  { key: "break", label: "小休憩", content: "小休憩", category: "break", minutes: 30 },
  { key: "phone", label: "電話対応", content: "電話対応", category: "indirect", minutes: 30 },
  { key: "clean", label: "片付け・清掃", content: "片付け・清掃", category: "indirect", minutes: 30 },
  { key: "help", label: "段取りの手伝い", content: "段取りの手伝い", category: "indirect", minutes: 30 },
  { key: "meeting", label: "会議", content: "会議", category: "indirect", minutes: 30 },
  { key: "wait", label: "材料・指示待ち", content: "材料・指示待ち", category: "waiting", minutes: 30 },
];

/** 作業区分ごとに、メモへ一言入れる言葉(手順書: 手待ちは原因を、手直しは内容をメモに書く) */
export const CATEGORY_MEMO_PRESETS: Partial<Record<WorkCategory, string[]>> = {
  rework: ["溶接の補修", "寸法の修正"],
  waiting: ["材料待ち", "図面待ち", "指示待ち"],
};

/** 画面で選べる日付(今日と、さかのぼって入れる日) */
export type ReportDate = { label: string; short: string };

/** 今日から過去 days 日ぶんの日付を作る(日本時間) */
export function recentDates(now: Date, days = 7): ReportDate[] {
  const long = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", weekday: "short" });
  const short = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" });
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    return { label: long.format(d), short: short.format(d) };
  });
}

/** 朝礼で工場長が指示した作業(手順書: 担当者ごとに 工番・工程No・作業量の目安 を伝える) */
export type PlanItem = { jobNo: string; processNo: number; quantity: number };

/** 見本の指示。本物にするときは、工場長が朝に入れた指示を、作業者ごとに読む */
export const SAMPLE_PLAN: PlanItem[] = [
  { jobNo: "S-101", processNo: 101, quantity: 20 },
  { jobNo: "S-101", processNo: 102, quantity: 20 },
  { jobNo: "S-101", processNo: 106, quantity: 28 },
];
