/**
 * 見積の状態(DB の estimate_status と同じ値)。
 * 画面(クライアント)とサーバーの両方から読むので、サーバー専用のファイルとは分けている。
 */
export const ESTIMATE_STATUSES = ["draft", "sent", "accepted", "rejected", "expired"] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

export const ESTIMATE_STATUS_LABEL: Record<EstimateStatus, string> = {
  draft: "作成中",
  sent: "提出済",
  accepted: "受注",
  rejected: "失注",
  expired: "期限切れ",
};
