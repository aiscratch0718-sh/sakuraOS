import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { createClient } from "@/lib/supabase/server";
import { updateProject } from "@/features/master/actions/project";
import { loadProjectList } from "@/features/projects/queries";
import { ProjectForm } from "../ProjectForm";
import { formatJpDate } from "@/lib/format";
import type { ProjectActionResult } from "@/features/master/schemas";

export const dynamic = "force-dynamic";

export default async function EditProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireSession();
  if (!["office", "ceo", "system"].includes(session.role)) {
    redirect("/pc/projects");
  }

  const supabase = await createClient();
  const [
    { data: project },
    { data: customers },
    { data: estimates },
    { data: invoices },
    summary,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select(
        "id, code, name, customer_id, status, started_at, ended_at, contract_amount_cents, note",
      )
      .eq("id", id)
      .eq("tenant_id", session.tenantId)
      .maybeSingle(),
    supabase
      .from("customers")
      .select("id, name")
      .eq("tenant_id", session.tenantId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("estimates")
      .select("id, estimate_no, title, status, issue_date, total_cents")
      .eq("tenant_id", session.tenantId)
      .eq("project_id", id)
      .order("issue_date", { ascending: false }),
    supabase
      .from("invoices")
      .select("id, invoice_no, title, status, issue_date, total_cents")
      .eq("tenant_id", session.tenantId)
      .eq("project_id", id)
      .order("issue_date", { ascending: false }),
    // 人工・売上・原価・粗利は、案件一覧と同じ集計(src/features/projects)を使う
    loadProjectList(session, id),
  ]);

  if (!project) {
    notFound();
  }

  // 工事概況サマリ計算
  const estimateTotalYen = (estimates ?? []).reduce(
    (s, e) => s + Math.round(Number(e.total_cents) / 100),
    0,
  );
  const invoicedYen = (invoices ?? [])
    .filter((i) => i.status !== "voided" && i.status !== "draft")
    .reduce((s, i) => s + Math.round(Number(i.total_cents) / 100), 0);
  const paidYen = (invoices ?? [])
    .filter((i) => i.status === "paid")
    .reduce((s, i) => s + Math.round(Number(i.total_cents) / 100), 0);
  const outstandingYen = invoicedYen - paidYen;
  const contractYen =
    typeof project.contract_amount_cents === "number"
      ? Math.round(project.contract_amount_cents / 100)
      : null;
  const row = summary.rows[0] ?? null;
  const finance = row?.finance ?? null;

  const action = async (
    prev: ProjectActionResult,
    formData: FormData,
  ): Promise<ProjectActionResult> => {
    "use server";
    return updateProject(id, prev, formData);
  };

  return (
    <div className="px-6 py-6 max-w-5xl mx-auto">
      <Link
        href="/pc/projects"
        className="inline-block text-[12px] text-blue underline mb-3"
      >
        ← 案件一覧へ戻る
      </Link>

      <h1 className="text-xl font-extrabold text-navy mb-1">
        {project.name}
      </h1>
      <p className="text-[12px] text-ink-2 mb-5">
        案件の内容の編集と、関連する見積書・請求書・原価の集計を表示しています。
      </p>

      {/* === 工事概況サマリ === */}
      <section className="panel-pad mb-4">
        <h2 className="panel-title">
          <span aria-hidden>📊</span>
          <span>売上原価集計(自動)</span>
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard
            label="請負金額(税抜)"
            value={
              contractYen !== null ? `¥${contractYen.toLocaleString("ja-JP")}` : "—"
            }
            color="blue"
          />
          <SummaryCard
            label="見積合計"
            value={`¥${estimateTotalYen.toLocaleString("ja-JP")}`}
            color="purple"
            sub={`${estimates?.length ?? 0} 件`}
          />
          <SummaryCard
            label="請求済み"
            value={`¥${invoicedYen.toLocaleString("ja-JP")}`}
            color="amber"
            sub={`未収 ¥${outstandingYen.toLocaleString("ja-JP")}`}
          />
          <SummaryCard
            label="実際人工"
            value={row ? `${row.manDays.toFixed(1)} 人工` : "—"}
            color="teal"
            sub={row ? `日報 ${row.hours.toFixed(1)} 時間 ÷ 8` : undefined}
          />
        </div>
        {finance && (
          <div className="mt-3 grid grid-cols-2 gap-3 text-[12px] md:grid-cols-4">
            <FigureBox label="売上(発行済みの請求・税抜)" value={`¥${finance.revenueYen.toLocaleString("ja-JP")}`} />
            <FigureBox
              label="原価合計"
              value={`¥${finance.costYen.toLocaleString("ja-JP")}`}
              sub={`労務 ¥${finance.laborYen.toLocaleString("ja-JP")} / 外注・仕入 ¥${finance.supplierYen.toLocaleString("ja-JP")} / 経費 ¥${finance.expenseYen.toLocaleString("ja-JP")}`}
            />
            <FigureBox
              label="粗利(売上 − 原価合計)"
              value={`${finance.profitYen >= 0 ? "+" : "−"}¥${Math.abs(finance.profitYen).toLocaleString("ja-JP")}`}
              tone={finance.profitYen >= 0 ? "good" : "bad"}
            />
            <FigureBox
              label="粗利率"
              value={finance.profitRatePct === null ? "—" : `${finance.profitRatePct.toFixed(1)} %`}
              sub={
                finance.profitRatePct === null
                  ? "発行済みの請求がまだありません"
                  : finance.costToContractPct === null
                    ? undefined
                    : `原価は請負金額の ${finance.costToContractPct.toFixed(1)} %`
              }
              tone={finance.profitRatePct === null ? undefined : finance.profitRatePct >= 0 ? "good" : "bad"}
            />
          </div>
        )}
        {summary.warnings.length > 0 && (
          <p role="alert" className="mt-2 text-[11px] font-bold text-red">
            一部のデータを読み込めませんでした({summary.warnings.join("、")})。数字は実際より少ない可能性があります。
          </p>
        )}
      </section>

      {/* === 関連見積 === */}
      <section className="panel-pad mb-4">
        <h2 className="panel-title">
          <span aria-hidden>📝</span>
          <span>関連見積書</span>
        </h2>
        {!estimates || estimates.length === 0 ? (
          <p className="text-[11px] text-ink-3 py-2">
            関連する見積書はありません。
          </p>
        ) : (
          <ul className="space-y-1 text-[12px]">
            {estimates.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between border-b border-line py-1.5"
              >
                <Link
                  href={`/pc/estimates/${e.id}`}
                  className="hover:underline flex-1 truncate"
                >
                  <span className="font-mono text-[10px] text-ink-3 mr-2">
                    {e.estimate_no ?? "—"}
                  </span>
                  <span className="font-bold">{e.title}</span>
                </Link>
                <span className="text-ink-2 text-[10px] whitespace-nowrap mr-2">
                  {formatJpDate(e.issue_date)}
                </span>
                <span className="font-mono text-[12px] font-bold text-navy whitespace-nowrap">
                  ¥{Math.round(Number(e.total_cents) / 100).toLocaleString("ja-JP")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* === 関連請求 === */}
      <section className="panel-pad mb-5">
        <h2 className="panel-title">
          <span aria-hidden>🧾</span>
          <span>関連請求書</span>
        </h2>
        {!invoices || invoices.length === 0 ? (
          <p className="text-[11px] text-ink-3 py-2">
            関連する請求書はありません。
          </p>
        ) : (
          <ul className="space-y-1 text-[12px]">
            {invoices.map((i) => (
              <li
                key={i.id}
                className="flex items-center justify-between border-b border-line py-1.5"
              >
                <Link
                  href={`/pc/invoices/${i.id}`}
                  className="hover:underline flex-1 truncate"
                >
                  <span className="font-mono text-[10px] text-ink-3 mr-2">
                    {i.invoice_no ?? "—"}
                  </span>
                  <span className="font-bold">{i.title}</span>
                </Link>
                <StatusBadge status={i.status} />
                <span className="text-ink-2 text-[10px] whitespace-nowrap mx-2">
                  {formatJpDate(i.issue_date)}
                </span>
                <span className="font-mono text-[12px] font-bold text-navy whitespace-nowrap">
                  ¥{Math.round(Number(i.total_cents) / 100).toLocaleString("ja-JP")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* === 編集フォーム === */}
      <section className="panel-pad">
        <h2 className="panel-title">
          <span aria-hidden>⚙️</span>
          <span>案件の編集</span>
        </h2>
        <ProjectForm
          initial={project}
          customers={customers ?? []}
          action={action}
          submitLabel="更新する"
        />
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  color,
  sub,
}: {
  label: string;
  value: string;
  color: "blue" | "purple" | "amber" | "teal";
  sub?: string;
}) {
  return (
    <div className={`kpi-card kpi-${color}`}>
      <div className="text-[11px] text-ink-2 mb-1">{label}</div>
      <div className="text-[18px] font-extrabold leading-none whitespace-nowrap">
        {value}
      </div>
      {sub && <div className="text-[10px] text-ink-3 mt-1">{sub}</div>}
    </div>
  );
}

function FigureBox({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="panel-pad bg-graybg">
      <div className="mb-0.5 text-[10px] font-bold text-ink-3">{label}</div>
      <div className={`text-[16px] font-extrabold ${tone === "good" ? "text-teal" : tone === "bad" ? "text-red" : "text-navy"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-ink-3">{sub}</div>}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    draft: "pill-blue",
    issued: "pill-amber",
    paid: "pill-teal",
    overdue: "pill-red",
    voided: "pill-red",
  };
  const label: Record<string, string> = {
    draft: "下書き",
    issued: "発行済",
    paid: "支払済",
    overdue: "期限超過",
    voided: "無効",
  };
  return <span className={map[status] ?? "pill-blue"}>{label[status] ?? status}</span>;
}
