import { z } from "zod";

// =========================================
// 顧客(客先)マスタ
// =========================================
export const CustomerInputSchema = z.object({
  name: z.string().trim().min(1, "客先名は必須です。").max(120),
  contactPerson: z.string().trim().max(80).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .max(120)
    .email("メールアドレスの形式が正しくありません。")
    .optional()
    .or(z.literal("")),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  note: z.string().trim().max(500).optional().or(z.literal("")),
  isActive: z.coerce.boolean().default(true),
});
export type CustomerInput = z.infer<typeof CustomerInputSchema>;

export type CustomerActionResult =
  | { ok: true; customerId: string }
  | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> };

// =========================================
// 工事案件(現場)マスタ
// =========================================
// DB の CHECK 制約(0016)と同じ。画面に出す名前は src/features/projects/metrics.ts
export const ProjectStatusValues = ["estimate", "active", "completed", "archived"] as const;

const optionalDate = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label}は YYYY-MM-DD 形式で入力してください。`)
    .optional()
    .or(z.literal(""));

export const ProjectInputSchema = z.object({
  code: z.string().trim().max(40).optional().or(z.literal("")),
  name: z.string().trim().min(1, "案件名は必須です。").max(120),
  customerId: z.string().uuid().optional().or(z.literal("")),
  status: z.enum(ProjectStatusValues).default("active"),
  startedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "開始日は YYYY-MM-DD 形式で入力してください。")
    .optional()
    .or(z.literal("")),
  endedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "終了日は YYYY-MM-DD 形式で入力してください。")
    .optional()
    .or(z.literal("")),
  contractAmountCents: z
    // 空("")を先に判定する。数字への変換を先にすると、空が 0 円として保存されてしまう(2026-11-29 に実データで確認して修正)
    .union([z.literal(""), z.coerce.number().int().min(0).max(1_000_000_000_000)])
    .optional(),
  note: z.string().trim().max(500).optional().or(z.literal("")),
  // ---- 0016 で足した項目 ----
  managerId: z.string().uuid("案件責任者の指定が正しくありません。").optional().or(z.literal("")),
  siteName: z.string().trim().max(120, "現場名は 120 文字までです。").optional().or(z.literal("")),
  siteAddress: z.string().trim().max(200, "現場住所は 200 文字までです。").optional().or(z.literal("")),
  estimateDueDate: optionalDate("見積期限"),
  /** 想定人工。0.1 人工きざみ、0〜99,999 */
  plannedManDays: z
    .union([
      z.literal(""),
      z.coerce
        .number({ invalid_type_error: "想定人工は数字で入力してください。" })
        .min(0, "想定人工は 0 以上で入力してください。")
        .max(99_999, "想定人工が大きすぎます。")
        .refine((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-6, "想定人工は小数 1 桁までです。"),
    ])
    .optional(),
});
export type ProjectInput = z.infer<typeof ProjectInputSchema>;

export type ProjectActionResult =
  | { ok: true; projectId: string }
  | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> };
