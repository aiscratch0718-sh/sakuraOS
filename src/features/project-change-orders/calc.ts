/**
 * 追加工事・仕様変更の台帳の計算。純粋関数のみ(DB・React に依存しない)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 追加工事・仕様変更は、追加原価と追加請求額を対で持ちます」。
 *   差額           = 追加請求額 − 追加原価(請求額が未定の行は出さない)
 *   合意済みの追加請求 = 合意状況が「合意済み」の行の請求額の合計(予実の画面で、売上に足す)
 *   回収できていない原価 = 請求額が未定の行 + 請求しない(自社負担)の行 の追加原価
 */
import type { BudgetCategory } from "@/features/project-budgets/calc";

export const CHANGE_KINDS = ["additional", "spec_change"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = { additional: "追加工事", spec_change: "仕様変更" };

export const AGREEMENT_STATUSES = ["pending", "agreed", "declined"] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];
export const AGREEMENT_STATUS_LABEL: Record<AgreementStatus, string> = {
  pending: "協議中",
  agreed: "合意済み",
  declined: "請求しない(自社負担)",
};

/** 件名・メモの長さの上限(DB も同じ) */
export const MAX_CHANGE_TITLE_LENGTH = 120;
export const MAX_CHANGE_NOTE_LENGTH = 300;
export const MAX_CHANGE_YEN = 99_999_999_999;

export type ChangeOrder = {
  id: string;
  seq: number;
  kind: ChangeKind;
  title: string;
  category: BudgetCategory;
  /** YYYY-MM-DD */
  occurredOn: string;
  costYen: number;
  /** 追加請求額(税抜)。null は未定 */
  billingYen: number | null;
  status: AgreementStatus;
  note: string;
};

/** 差額 = 追加請求額 − 追加原価。請求額が未定なら null */
export function changeDiffYen(row: Pick<ChangeOrder, "costYen" | "billingYen">): number | null {
  return row.billingYen === null ? null : Math.round(row.billingYen) - Math.round(row.costYen);
}

/** 請求額がまだ決まっていない行か(画面で赤と「未定」の文字で示す) */
export function isBillingUndecided(row: Pick<ChangeOrder, "billingYen">): boolean {
  return row.billingYen === null;
}

export type ChangeOrderSummary = {
  count: number;
  /** 追加原価の合計 */
  costYen: number;
  /** 合意済みの追加請求額の合計(売上に足してよい分) */
  agreedBillingYen: number;
  agreedCount: number;
  /** 協議中で、金額は入っている分の合計(まだ売上に足さない) */
  pendingBillingYen: number;
  pendingCount: number;
  /** 請求額が未定の件数と、その追加原価 */
  undecidedCount: number;
  undecidedCostYen: number;
  /** 請求しない(自社負担)の件数と、その追加原価 */
  declinedCount: number;
  declinedCostYen: number;
  /** 合意済みの分の差額(請求 − 原価) */
  agreedDiffYen: number;
};

export function summarizeChangeOrders(rows: readonly Pick<ChangeOrder, "costYen" | "billingYen" | "status">[]): ChangeOrderSummary {
  const s: ChangeOrderSummary = {
    count: rows.length,
    costYen: 0,
    agreedBillingYen: 0,
    agreedCount: 0,
    pendingBillingYen: 0,
    pendingCount: 0,
    undecidedCount: 0,
    undecidedCostYen: 0,
    declinedCount: 0,
    declinedCostYen: 0,
    agreedDiffYen: 0,
  };
  for (const r of rows) {
    const cost = Math.max(0, Math.round(r.costYen));
    s.costYen += cost;
    if (r.status === "agreed" && r.billingYen !== null) {
      s.agreedCount += 1;
      s.agreedBillingYen += Math.round(r.billingYen);
      s.agreedDiffYen += Math.round(r.billingYen) - cost;
    } else if (r.status === "declined") {
      s.declinedCount += 1;
      s.declinedCostYen += cost;
    } else if (r.billingYen === null) {
      s.undecidedCount += 1;
      s.undecidedCostYen += cost;
    } else {
      s.pendingCount += 1;
      s.pendingBillingYen += Math.round(r.billingYen);
    }
  }
  return s;
}
