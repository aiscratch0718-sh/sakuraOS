/**
 * 工事請負契約書のための決まりごと。純粋関数のみ(DB・React に依存しない)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「4. 契約書」。
 */

/** 支払条件の選択肢(デモと同じ 4 つ。手入力もできる) */
export const PAYMENT_TERMS = [
  "完成引渡し時に全額",
  "着手時30%・完成時70%",
  "着手時50%・完成時50%",
  "月末締め 出来高払い",
] as const;

export const MAX_PAYMENT_TERMS_LENGTH = 100;

/**
 * 収入印紙の目安(建設工事の請負に関する契約書・軽減税率)。
 *
 * - 消費税額が区分して書かれているので、税抜の金額で判定する
 * - 軽減税率は 2027 年 3 月 31 日までに作成する契約書が対象(国税庁「印紙税の軽減措置」)。
 *   それより後の契約日では本則の税率になるので、目安として null を返し、画面で「税務署に確認」と出す
 * - あくまで目安。最終的な判断は税理士・税務署に確認する
 */
const REDUCED_RATE_TABLE: { upToYen: number; stampYen: number }[] = [
  { upToYen: 9_999, stampYen: 0 }, // 1 万円未満は非課税
  { upToYen: 2_000_000, stampYen: 200 },
  { upToYen: 3_000_000, stampYen: 500 },
  { upToYen: 5_000_000, stampYen: 1_000 },
  { upToYen: 10_000_000, stampYen: 5_000 },
  { upToYen: 50_000_000, stampYen: 10_000 },
  { upToYen: 100_000_000, stampYen: 30_000 },
  { upToYen: 500_000_000, stampYen: 60_000 },
  { upToYen: 1_000_000_000, stampYen: 160_000 },
  { upToYen: 5_000_000_000, stampYen: 320_000 },
];
const REDUCED_RATE_MAX_YEN = 480_000;
export const REDUCED_RATE_LAST_DATE = "2027-03-31";

export type StampDuty = { yen: number; note: string } | null;

export function constructionStampDuty(amountExTaxYen: number, contractDate: string): StampDuty {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(contractDate) || contractDate > REDUCED_RATE_LAST_DATE) return null;
  const amount = Math.max(0, Math.floor(amountExTaxYen));
  const row = REDUCED_RATE_TABLE.find((r) => amount <= r.upToYen);
  const yen = row ? row.stampYen : REDUCED_RATE_MAX_YEN;
  return { yen, note: yen === 0 ? "1 万円未満のため不要" : "建設工事請負契約書の軽減税率" };
}

/** 契約書の条文(デモのサンプル。御社の雛形が届いたら差し替える) */
export const SAMPLE_CLAUSES = [
  "乙は、見積書記載の仕様に基づき工事を完成させ、甲に引き渡す。",
  "工事内容の変更・追加が生じた場合は、甲乙協議のうえ書面で定める。",
  "天候不順その他乙の責めに帰さない事由により工期の延長が必要な場合、乙は甲に延長を求めることができる。",
  "本契約に定めのない事項は、民間建設工事標準請負契約約款に準じ、甲乙誠意をもって協議する。",
] as const;
