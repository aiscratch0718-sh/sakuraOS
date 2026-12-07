/**
 * 見本の案件(原価管理・工事概況・スマホのホーム・請求書の作成で使う)。
 *
 * 2026-12-08 畠中様: 「見本のまま、辻褄が合うように作り直せば良い」。
 * これらの画面はまだ実データにつないでいないが、デモで開いたときに、
 * 実データの画面(案件一覧・予実・完工の比較)と名前や数字が食い違わないよう、
 * デモの案件(supabase/demo/*.sql の架空の工事)と同じ内容にそろえている。
 *
 * そろえている数字:
 *  - 杜の子保育園: 完工の比較の画面と同じ(売上 824,580 / 最終原価 672,500 / 粗利 152,080 / 18.4%)
 *  - 多賀城工場:   施工中の予実の画面と同じ(売上の見込み 1,930,660 / 完成時の予想原価 1,648,500 / 14.6%)
 *  - ほかの 4 件:  請負金額はデモの案件と同じ。原価は見本の数字(粗利率 22% 前後)
 *
 * 載せるのは受注した案件(工事中・完工)だけ。見積中の案件は、金額が決まっていないので入れない。
 * デモの案件を変えたら、ここも合わせて直すこと。実データにつなぐときは、このファイルごと消す。
 *
 * 実在の方のお名前は書かない(現場リーダーは、手配表と同じ「未設定」)。
 */
import type { ProjectRow } from "./mock-projects";

export type SampleProject = ProjectRow & {
  /** 売上の見込み(税抜)= 請負金額 + 合意済みの追加請求 */
  revenueYen: number;
  /** 原価。完工した工事は最終原価、工事中は完成時の予想 */
  costYen: number;
};

const NO_LEADER = "未設定";

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    id: "p1",
    code: "",
    name: "ひより食堂 厨房給排水工事",
    customer: "株式会社 ひより食堂",
    workType: "給排水工事",
    progressPct: 100,
    plannedPct: 100,
    startedAt: "2026-10-08",
    dueAt: "2026-10-20",
    contractYen: 435_500,
    status: "completed",
    leader: NO_LEADER,
    crew: 3,
    lat: 38.3167,
    lng: 141.0222,
    address: "宮城県塩竈市海岸通",
    revenueYen: 435_500,
    costYen: 339_700,
  },
  {
    id: "p2",
    code: "",
    name: "杜の子保育園 給水管更新工事",
    customer: "社会福祉法人 杜の子会",
    workType: "給水管工事",
    progressPct: 100,
    plannedPct: 100,
    startedAt: "2026-11-07",
    dueAt: "2026-11-23",
    contractYen: 764_580,
    status: "completed",
    leader: NO_LEADER,
    crew: 3,
    lat: 38.2743,
    lng: 140.9712,
    address: "宮城県仙台市宮城野区福室",
    revenueYen: 824_580,
    costYen: 672_500,
  },
  {
    id: "p3",
    code: "",
    name: "仙台工場 冷却水配管更新工事",
    customer: "みなと食品株式会社",
    workType: "プラント配管工事",
    progressPct: 45,
    plannedPct: 45,
    startedAt: "2026-11-25",
    dueAt: "2026-12-25",
    contractYen: 2_386_000,
    status: "active",
    leader: NO_LEADER,
    crew: 4,
    lat: 38.2711,
    lng: 141.0105,
    address: "宮城県仙台市宮城野区港 3丁目",
    revenueYen: 2_386_000,
    costYen: 1_861_100,
  },
  {
    id: "p4",
    code: "",
    name: "多賀城工場 プロセス配管工事",
    customer: "北杜化成株式会社",
    workType: "プラント配管工事",
    progressPct: 20,
    plannedPct: 20,
    startedAt: "2026-12-02",
    dueAt: "2027-01-01",
    contractYen: 1_810_660,
    status: "active",
    leader: NO_LEADER,
    crew: 3,
    lat: 38.2937,
    lng: 141.0043,
    address: "宮城県多賀城市栄 2丁目",
    revenueYen: 1_930_660,
    costYen: 1_648_500,
  },
  {
    id: "p5",
    code: "",
    name: "岩沼工場 給水配管増設工事",
    customer: "東北精機株式会社",
    workType: "給水管工事",
    progressPct: 25,
    plannedPct: 25,
    startedAt: "2026-12-04",
    dueAt: "2026-12-19",
    contractYen: 663_720,
    status: "active",
    leader: NO_LEADER,
    crew: 3,
    lat: 38.1043,
    lng: 140.8702,
    address: "宮城県岩沼市下野郷",
    revenueYen: 663_720,
    costYen: 517_700,
  },
  {
    id: "p6",
    code: "",
    name: "グランメゾン八幡 共用部排水立管更新",
    customer: "株式会社 宮城レジデンス",
    workType: "排水管工事",
    progressPct: 0,
    plannedPct: 0,
    startedAt: "2026-12-13",
    dueAt: "2027-01-06",
    contractYen: 1_400_160,
    status: "upcoming",
    leader: NO_LEADER,
    crew: 4,
    lat: 38.2702,
    lng: 140.8513,
    address: "宮城県仙台市青葉区八幡",
    revenueYen: 1_400_160,
    costYen: 1_092_100,
  },
];

/* ============================================================
   純粋関数(原価管理・工事概況で共通)
   ============================================================ */

export type SampleFinance = {
  revenue: number;
  cost: number;
  profit: number;
  /** 利益率(%、小数 1 桁)。売上が 0 のときは 0 */
  marginPct: number;
  /** 原価率(0〜1)。売上が 0 のときは 0 */
  costRate: number;
};

/** 1 案件の売上・原価・利益・利益率 */
export function sampleFinance(project: SampleProject): SampleFinance {
  const revenue = project.revenueYen;
  const cost = project.costYen;
  const profit = revenue - cost;
  return {
    revenue,
    cost,
    profit,
    marginPct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
    costRate: revenue > 0 ? cost / revenue : 0,
  };
}

export type SampleMonth = { month: string; revenue: number; cost: number; profit: number };

const DAY_MS = 86_400_000;
const utc = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);

/**
 * 金額を、工期の日数に応じて月ごとに分ける。端数は最後の月に寄せるので、月の合計は元の金額と必ず一致する。
 * 返すのは "YYYY-MM" → 円。
 */
function splitByMonth(total: number, startedAt: string, dueAt: string): Map<string, number> {
  const start = utc(startedAt);
  const end = Math.max(start, utc(dueAt));
  const days = new Map<string, number>();
  for (let t = start; t <= end; t += DAY_MS) {
    const key = new Date(t).toISOString().slice(0, 7);
    days.set(key, (days.get(key) ?? 0) + 1);
  }
  const allDays = Math.round((end - start) / DAY_MS) + 1;
  const out = new Map<string, number>();
  const keys = [...days.keys()];
  let used = 0;
  keys.forEach((key, i) => {
    const yen = i === keys.length - 1 ? total - used : Math.floor((total * (days.get(key) ?? 0)) / allDays);
    used += yen;
    out.set(key, yen);
  });
  return out;
}

/**
 * 月ごとの売上・原価・利益。months は "2026/9" や "2026/09" の形(どちらでもよい)。
 * 工期が months の外にかかる分は、どの月にも入らない。
 */
export function sampleMonthly(projects: SampleProject[], months: string[]): SampleMonth[] {
  const revenue = new Map<string, number>();
  const cost = new Map<string, number>();
  for (const p of projects) {
    for (const [key, yen] of splitByMonth(p.revenueYen, p.startedAt, p.dueAt)) revenue.set(key, (revenue.get(key) ?? 0) + yen);
    for (const [key, yen] of splitByMonth(p.costYen, p.startedAt, p.dueAt)) cost.set(key, (cost.get(key) ?? 0) + yen);
  }
  return months.map((month) => {
    const [y, m] = month.split("/");
    const key = `${y}-${String(Number(m)).padStart(2, "0")}`;
    const rev = revenue.get(key) ?? 0;
    const cst = cost.get(key) ?? 0;
    return { month, revenue: rev, cost: cst, profit: rev - cst };
  });
}
