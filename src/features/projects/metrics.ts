/**
 * 案件一覧の集計ロジック。純粋関数のみ(DB・React に依存しない)。
 * 金額はすべて円(整数)。日付は YYYY-MM-DD の文字列(基準は日本時間)。
 */

/** 1 人工とみなす作業時間(時間)。日報の作業時間 ÷ この値 = 人工 */
export const HOURS_PER_MAN_DAY = 8;

/** DB の projects.status に入る値(CHECK 制約と同じ) */
export const PROJECT_STATUSES = ["estimate", "active", "completed", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** 画面に出す名前。クラフトバンクの「見積 / 受注・工事中 / 完工」に合わせる(「見積」は 0016 で追加) */
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  estimate: "見積",
  active: "受注・工事中",
  completed: "完工",
  archived: "保管(非表示)",
};

export function isProjectStatus(value: string): value is ProjectStatus {
  return (PROJECT_STATUSES as readonly string[]).includes(value);
}

/** DB から読んだ案件 1 件分 */
export type ProjectBase = {
  id: string;
  code: string | null;
  name: string;
  status: string;
  customerName: string | null;
  startedAt: string | null;
  endedAt: string | null;
  /** 請負金額(税抜・円)。未入力は null */
  contractYen: number | null;
  updatedAt: string;
  /** 案件責任者 */
  managerId: string | null;
  managerName: string | null;
  siteName: string | null;
  siteAddress: string | null;
  /** 見積期限 */
  estimateDueDate: string | null;
  /** 想定人工。未入力は null */
  plannedManDays: number | null;
};

/** 案件ごとに足し合わせる数字の元 */
export type ProjectFacts = {
  /** 日報の作業時間と人件費(案件ごとに 1 行) */
  labor: { projectId: string; hours: number; laborYen: number }[];
  /** 発行済みの請求(税抜)。下書き・無効は入れない */
  revenue: { projectId: string; yen: number }[];
  /** 外注・仕入の請求 */
  supplier: { projectId: string; yen: number }[];
  /** 経費(領収書) */
  expense: { projectId: string; yen: number }[];
};

export type ProjectFinance = {
  /** 売上 = 発行済みの請求の合計(税抜) */
  revenueYen: number;
  /** 概算労務費 = 日報の作業時間 × 時給 */
  laborYen: number;
  /** 外注・仕入 */
  supplierYen: number;
  /** 経費 */
  expenseYen: number;
  /** 原価合計 = 労務費 + 外注・仕入 + 経費 */
  costYen: number;
  /** 粗利 = 売上 − 原価合計 */
  profitYen: number;
  /** 粗利率(%)。売上が 0 のときは計算できないので null */
  profitRatePct: number | null;
  /** 原価 ÷ 請負金額(%)。請負金額が未入力・0 のときは null */
  costToContractPct: number | null;
};

export type ProjectListRow = ProjectBase & {
  status: ProjectStatus;
  /** 実際人工(日報の作業時間 ÷ 8)。小数 1 桁 */
  manDays: number;
  hours: number;
  /** 人工進捗(%)= 実際人工 ÷ 想定人工。想定人工が未入力・0 のときは null。100 を超えたら想定より多くかかっている */
  manDayProgressPct: number | null;
  /** 工事中で、終了予定日を過ぎている */
  overdue: boolean;
  /** 見積中で、見積期限を過ぎている */
  estimateOverdue: boolean;
  /** 金額を見られる役割のときだけ入る */
  finance: ProjectFinance | null;
};

function sumBy(items: { projectId: string; yen: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of items) map.set(it.projectId, (map.get(it.projectId) ?? 0) + it.yen);
  return map;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 案件の一覧に、案件ごとの人工・売上・原価・粗利を付ける。
 * withFinance が false のとき(金額を見せない役割)は finance を null にする。
 */
export function buildProjectRows(
  projects: ProjectBase[],
  facts: ProjectFacts,
  today: string,
  withFinance: boolean,
): ProjectListRow[] {
  const labor = new Map(facts.labor.map((l) => [l.projectId, l]));
  const revenue = sumBy(facts.revenue);
  const supplier = sumBy(facts.supplier);
  const expense = sumBy(facts.expense);

  return projects.map((p) => {
    const status: ProjectStatus = isProjectStatus(p.status) ? p.status : "active";
    const hours = labor.get(p.id)?.hours ?? 0;
    let finance: ProjectFinance | null = null;
    if (withFinance) {
      const revenueYen = Math.round(revenue.get(p.id) ?? 0);
      const laborYen = Math.round(labor.get(p.id)?.laborYen ?? 0);
      const supplierYen = Math.round(supplier.get(p.id) ?? 0);
      const expenseYen = Math.round(expense.get(p.id) ?? 0);
      const costYen = laborYen + supplierYen + expenseYen;
      const profitYen = revenueYen - costYen;
      finance = {
        revenueYen,
        laborYen,
        supplierYen,
        expenseYen,
        costYen,
        profitYen,
        profitRatePct: revenueYen > 0 ? round1((profitYen / revenueYen) * 100) : null,
        costToContractPct: p.contractYen && p.contractYen > 0 ? round1((costYen / p.contractYen) * 100) : null,
      };
    }
    const manDays = round1(hours / HOURS_PER_MAN_DAY);
    return {
      ...p,
      status,
      hours: round1(hours),
      manDays,
      manDayProgressPct: p.plannedManDays && p.plannedManDays > 0 ? Math.round((manDays / p.plannedManDays) * 100) : null,
      overdue: status === "active" && p.endedAt !== null && p.endedAt < today,
      estimateOverdue: status === "estimate" && p.estimateDueDate !== null && p.estimateDueDate < today,
      finance,
    };
  });
}

export type ProjectSummary = {
  /** 見積中の件数 */
  estimateCount: number;
  /** 見積中で、見積期限を過ぎている件数 */
  estimateOverdueCount: number;
  activeCount: number;
  /** 工事中の案件の請負金額の合計(未入力は 0 として足す) */
  activeContractYen: number;
  /** 工事中で請負金額が未入力の件数 */
  activeWithoutContract: number;
  overdueCount: number;
  completedCount: number;
};

export function summarizeProjects(rows: ProjectListRow[]): ProjectSummary {
  const active = rows.filter((r) => r.status === "active");
  return {
    estimateCount: rows.filter((r) => r.status === "estimate").length,
    estimateOverdueCount: rows.filter((r) => r.estimateOverdue).length,
    activeCount: active.length,
    activeContractYen: active.reduce((sum, r) => sum + (r.contractYen ?? 0), 0),
    activeWithoutContract: active.filter((r) => r.contractYen === null).length,
    overdueCount: active.filter((r) => r.overdue).length,
    completedCount: rows.filter((r) => r.status === "completed").length,
  };
}
