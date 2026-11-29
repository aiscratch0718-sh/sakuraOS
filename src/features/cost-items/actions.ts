"use server";

/**
 * 原価表 CSV の取り込み(Server Action)。
 *
 * - 取り込めるのは 事務 / 管理者 / system だけ(DB の関数と RLS でも同じ制限)
 * - 画面から届いた行は、ここでもう一度 zod で検証する(画面の確認表示は参考で、信用しない)
 * - 材料の更新・取り込みの記録・監査ログは、DB の関数 import_cost_items が 1 トランザクションで行う
 *   (途中で失敗したら全部取り消される)
 * - 同じ CSV を 2 回取り込んでも、材料は変わらない(品番で上書き)
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { MAX_IMPORT_ROWS } from "./csv";
import { canUseCostItems } from "./queries";

export type ImportCostItemsResult =
  | { ok: true; rowCount: number; newCount: number; changedCount: number }
  | { ok: false; error: string };

const RowSchema = z.object({
  code: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  spec: z.string().trim().max(120),
  unit: z.string().trim().min(1).max(20),
  costYen: z.number().finite().positive().max(9_999_999_999),
  category: z.string().trim().min(1).max(40),
  supplier: z.string().trim().max(80),
});

const ImportSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  rows: z.array(RowSchema).min(1).max(MAX_IMPORT_ROWS),
});

const ResultSchema = z.object({
  row_count: z.number(),
  new_count: z.number(),
  changed_count: z.number(),
});

export async function importCostItems(input: { fileName: string; rows: unknown[] }): Promise<ImportCostItemsResult> {
  const session = await requireSession();
  if (!canUseCostItems(session.role)) return { ok: false, error: "原価表を取り込む権限がありません。" };

  const parsed = ImportSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "取り込む内容に正しくない行があります。CSV を読み込み直してください。" };
  }
  const codes = new Set(parsed.data.rows.map((r) => r.code));
  if (codes.size !== parsed.data.rows.length) {
    return { ok: false, error: "同じ品番の行が 2 つ以上あります。CSV を確認してください。" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_cost_items", {
    p_file_name: parsed.data.fileName,
    p_rows: parsed.data.rows.map((r) => ({
      code: r.code,
      name: r.name,
      spec: r.spec,
      unit: r.unit,
      cost_yen: r.costYen,
      category: r.category,
      supplier: r.supplier,
    })),
  });
  if (error) {
    console.error(
      JSON.stringify({ event: "cost_items.import_failed", tenant_id: session.tenantId, user_id: session.userId, code: error.code, message: error.message }),
    );
    return {
      ok: false,
      error:
        error.code === "42501"
          ? "原価表を取り込む権限がありません。"
          : "原価表を更新できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  const result = ResultSchema.safeParse(data);
  revalidatePath("/pc/cost-items");
  if (!result.success) return { ok: true, rowCount: parsed.data.rows.length, newCount: 0, changedCount: 0 };
  return { ok: true, rowCount: result.data.row_count, newCount: result.data.new_count, changedCount: result.data.changed_count };
}
