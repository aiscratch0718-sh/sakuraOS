import "server-only";

/**
 * 原価表の読み込み。
 *
 * - 見られるのは 事務 / 管理者 / system だけ(RLS でも同じ制限。ここでも役割を確認する)
 * - tenant_id で絞る
 * - 問い合わせは 2 本(原価表 + 直近の取り込みの記録)を並列
 * - migration 0017 がまだ適用されていない環境では、画面にその旨を出せるように tableMissing を返す
 */
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";

/** 一度に読む材料の上限。超えたら画面に知らせる */
const ITEM_LIMIT = 10000;

export function canUseCostItems(role: SessionContext["role"]): boolean {
  return role === "office" || role === "ceo" || role === "system";
}

export type CostItem = {
  id: string;
  code: string;
  name: string;
  spec: string;
  unit: string;
  costYen: number;
  category: string;
  supplier: string;
  /** 直前の仕入単価(変わったことが無ければ null) */
  previousCostYen: number | null;
  /** 直近の取り込みで追加された */
  isNew: boolean;
  /** 直近の取り込みで単価が変わった */
  changedInLastImport: boolean;
};

export type CostImportLog = {
  id: string;
  fileName: string;
  rowCount: number;
  newCount: number;
  changedCount: number;
  importedBy: string | null;
  createdAt: string;
};

export type CostItemsData = {
  items: CostItem[];
  lastImport: CostImportLog | null;
  truncated: boolean;
  tableMissing: boolean;
};

const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /cost_items|cost_item_imports/.test(error.message ?? "") && /does not exist|Could not find/.test(error.message ?? ""));

export async function loadCostItems(session: SessionContext): Promise<CostItemsData> {
  if (!canUseCostItems(session.role)) return { items: [], lastImport: null, truncated: false, tableMissing: false };

  const supabase = await createClient();
  const [itemsRes, importRes] = await Promise.all([
    supabase
      .from("cost_items")
      .select("id, code, name, spec, unit, cost_yen, category, supplier, previous_cost_yen, cost_changed_at, created_at")
      .eq("tenant_id", session.tenantId)
      .eq("is_active", true)
      .order("category")
      .order("code")
      .limit(ITEM_LIMIT),
    supabase
      .from("cost_item_imports")
      .select("id, file_name, row_count, new_count, changed_count, created_at, importer:profiles!cost_item_imports_imported_by_fkey(display_name)")
      .eq("tenant_id", session.tenantId)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  if (isMissingTable(itemsRes.error) || isMissingTable(importRes.error)) {
    return { items: [], lastImport: null, truncated: false, tableMissing: true };
  }
  if (itemsRes.error) throw new Error(`原価表の読み込みに失敗しました: ${itemsRes.error.message}`);
  if (importRes.error) throw new Error(`取り込みの記録の読み込みに失敗しました: ${importRes.error.message}`);

  const last = (importRes.data ?? [])[0] as
    | {
        id: string;
        file_name: string;
        row_count: number;
        new_count: number;
        changed_count: number;
        created_at: string;
        importer: { display_name: string } | { display_name: string }[] | null;
      }
    | undefined;
  const importer = last ? (Array.isArray(last.importer) ? last.importer[0] : last.importer) : null;
  // 取り込みの関数は、材料と記録に同じ時刻を入れる。時刻が一致する材料 = 直近の取り込みで追加・改定されたもの
  const lastAt = last ? Date.parse(last.created_at) : null;
  const sameTime = (iso: string | null) => lastAt !== null && iso !== null && Date.parse(iso) === lastAt;

  const data = itemsRes.data ?? [];
  return {
    items: data.map((r) => ({
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      spec: (r.spec as string) ?? "",
      unit: r.unit as string,
      costYen: Number(r.cost_yen),
      category: r.category as string,
      supplier: (r.supplier as string) ?? "",
      previousCostYen: r.previous_cost_yen === null ? null : Number(r.previous_cost_yen),
      isNew: sameTime(r.created_at as string),
      changedInLastImport: sameTime(r.cost_changed_at as string | null),
    })),
    lastImport: last
      ? {
          id: last.id,
          fileName: last.file_name,
          rowCount: last.row_count,
          newCount: last.new_count,
          changedCount: last.changed_count,
          importedBy: importer?.display_name ?? null,
          createdAt: last.created_at,
        }
      : null,
    truncated: data.length >= ITEM_LIMIT,
    tableMissing: false,
  };
}
