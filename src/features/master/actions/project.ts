"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import {
  ProjectInputSchema,
  type ProjectActionResult,
  type ProjectInput,
} from "../schemas";

function ensureMasterRole(role: string): string | null {
  if (!["office", "ceo", "system"].includes(role)) {
    return "マスタを編集する権限がありません。";
  }
  return null;
}

function parseFormData(formData: FormData) {
  const amountRaw = String(formData.get("contractAmountCents") ?? "").trim();
  return ProjectInputSchema.safeParse({
    code: formData.get("code") ?? "",
    name: formData.get("name") ?? "",
    customerId: formData.get("customerId") ?? "",
    status: formData.get("status") ?? "active",
    startedAt: formData.get("startedAt") ?? "",
    endedAt: formData.get("endedAt") ?? "",
    contractAmountCents: amountRaw === "" ? "" : Number(amountRaw),
    note: formData.get("note") ?? "",
    managerId: formData.get("managerId") ?? "",
    siteName: formData.get("siteName") ?? "",
    siteAddress: formData.get("siteAddress") ?? "",
    estimateDueDate: formData.get("estimateDueDate") ?? "",
    plannedManDays: String(formData.get("plannedManDays") ?? "").trim(),
  });
}

/** フォームの値 → projects の列(登録と更新で同じ対応を使う) */
function toColumns(data: ProjectInput) {
  return {
    code: data.code || null,
    name: data.name,
    customer_id: data.customerId || null,
    status: data.status,
    started_at: data.startedAt || null,
    ended_at: data.endedAt || null,
    contract_amount_cents: typeof data.contractAmountCents === "number" ? data.contractAmountCents : null,
    note: data.note || null,
    manager_id: data.managerId || null,
    site_name: data.siteName || null,
    site_address: data.siteAddress || null,
    estimate_due_date: data.estimateDueDate || null,
    planned_man_days: typeof data.plannedManDays === "number" ? data.plannedManDays : null,
  };
}

/**
 * 選ばれた 元請け・案件責任者 が、自分のテナントのものかを確認する。
 * (外部キーは「存在するか」しか見ないので、他テナントの ID を弾くのはここ)
 */
async function checkReferences(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
  data: ProjectInput,
): Promise<Record<string, string[]> | null> {
  const [customer, manager] = await Promise.all([
    data.customerId
      ? supabase.from("customers").select("id").eq("id", data.customerId).eq("tenant_id", tenantId).maybeSingle()
      : null,
    data.managerId
      ? supabase.from("profiles").select("id").eq("id", data.managerId).eq("tenant_id", tenantId).maybeSingle()
      : null,
  ]);
  const errors: Record<string, string[]> = {};
  if (customer && !customer.data) errors.customerId = ["選んだ元請けが見つかりません。"];
  if (manager && !manager.data) errors.managerId = ["選んだ案件責任者が見つかりません。"];
  return Object.keys(errors).length > 0 ? errors : null;
}

export async function createProject(
  prev: ProjectActionResult,
  formData: FormData,
): Promise<ProjectActionResult> {
  void prev;
  const session = await requireSession();
  const roleError = ensureMasterRole(session.role);
  if (roleError) return { ok: false, formError: roleError };

  const parsed = parseFormData(formData);
  if (!parsed.success) {
    return { ok: false, fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const supabase = await createClient();
  const refErrors = await checkReferences(supabase, session.tenantId, parsed.data);
  if (refErrors) return { ok: false, fieldErrors: refErrors };

  const { data, error } = await supabase
    .from("projects")
    .insert({ tenant_id: session.tenantId, ...toColumns(parsed.data) })
    .select("id")
    .single();

  if (error || !data) {
    return {
      ok: false,
      formError:
        error?.code === "23505"
          ? "案件コードが他の案件と重複しています。"
          : "保存に失敗しました。もう一度お試しください。",
    };
  }

  await supabase.from("audit_log").insert({
    tenant_id: session.tenantId,
    actor_id: session.userId,
    action: "project.created",
    target_type: "project",
    target_id: data.id,
    diff: { name: parsed.data.name, code: parsed.data.code || null },
  });

  revalidatePath("/pc/projects");
  redirect("/pc/projects");
}

export async function updateProject(
  projectId: string,
  prev: ProjectActionResult,
  formData: FormData,
): Promise<ProjectActionResult> {
  void prev;
  const session = await requireSession();
  const roleError = ensureMasterRole(session.role);
  if (roleError) return { ok: false, formError: roleError };

  const parsed = parseFormData(formData);
  if (!parsed.success) {
    return { ok: false, fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("projects")
    .select("id, tenant_id")
    .eq("id", projectId)
    .maybeSingle();

  if (!existing) {
    return { ok: false, formError: "対象の案件が見つかりません。" };
  }
  if (existing.tenant_id !== session.tenantId) {
    return { ok: false, formError: "この案件は編集できません。" };
  }

  const refErrors = await checkReferences(supabase, session.tenantId, parsed.data);
  if (refErrors) return { ok: false, fieldErrors: refErrors };

  const { error } = await supabase
    .from("projects")
    .update(toColumns(parsed.data))
    .eq("id", projectId)
    .eq("tenant_id", session.tenantId);

  if (error) {
    return {
      ok: false,
      formError:
        error.code === "23505"
          ? "案件コードが他の案件と重複しています。"
          : "更新に失敗しました。",
    };
  }

  await supabase.from("audit_log").insert({
    tenant_id: session.tenantId,
    actor_id: session.userId,
    action: "project.updated",
    target_type: "project",
    target_id: projectId,
    diff: { name: parsed.data.name },
  });

  revalidatePath("/pc/projects");
  redirect("/pc/projects");
}
