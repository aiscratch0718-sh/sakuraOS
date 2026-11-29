import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createProject } from "@/features/master/actions/project";
import { ProjectForm } from "../ProjectForm";

export const dynamic = "force-dynamic";

export default async function NewProjectPage() {
  const session = await requireSession();
  if (!["office", "ceo", "system"].includes(session.role)) {
    redirect("/pc/projects");
  }

  const supabase = await createClient();
  const [{ data: customers }, { data: members }] = await Promise.all([
    supabase
      .from("customers")
      .select("id, name")
      .eq("tenant_id", session.tenantId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase.from("profiles").select("id, display_name").eq("tenant_id", session.tenantId).order("display_name"),
  ]);

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">
      <Link
        href="/pc/projects"
        className="inline-block text-[12px] text-blue underline mb-3"
      >
        ← 案件一覧へ戻る
      </Link>

      <h1 className="text-xl font-extrabold text-navy mb-1">新規案件追加</h1>
      <p className="text-[12px] text-ink-2 mb-5">
        登録した案件は、日報の入力と手配表で選べるようになります。
      </p>

      <ProjectForm
        customers={customers ?? []}
        members={(members ?? []).map((m) => ({ id: m.id, name: m.display_name }))}
        action={createProject}
        submitLabel="登録する"
      />
    </div>
  );
}
