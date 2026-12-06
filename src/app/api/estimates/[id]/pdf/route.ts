import { NextResponse } from "next/server";
import { requireSession } from "@/server/auth/session";
import { createClient } from "@/lib/supabase/server";
import { generateQuotePdf, type DocItem, type StampDef } from "@/features/billing/pdf/generator";
import { toCompanyInfo } from "@/features/company-profile/queries";
import { loadEstimateDocument, workPeriodText } from "@/features/estimates/document";
import { canUseEstimates } from "@/features/estimates/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 見積書の PDF(お客様向け)。
 *
 * 画面の見積書(/pc/estimates/[id]/document の「お客様に出す表示」)と同じ読み込み(features/estimates/document.ts)を使い、内容をそろえる。
 * 原価は読まない(お客様向けの PDF に原価を出さないため、そもそも読み込まない)。
 * 発行元は自社情報(設定 → 自社情報)。未設定のときは会社名だけを印字する。
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canUseEstimates(session.role)) return NextResponse.json({ error: "権限がありません" }, { status: 403 });
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "見積が見つかりません" }, { status: 404 });

  const doc = await loadEstimateDocument(session.tenantId, id, { withCosts: false });
  if (!doc) return NextResponse.json({ error: "見積が見つかりません" }, { status: 404 });

  const selectedStamps: StampDef[] = doc.stampOptions
    .filter((s) => doc.stamps[s.key])
    .map((s) => ({ stampKey: s.key, displayName: s.name, roleName: s.roleName, imagePath: s.imagePath, isCompanyStamp: s.isCompanyStamp }));
  const items: DocItem[] = doc.lines.map((l) => ({
    name: l.name,
    spec: l.spec || undefined,
    description: null,
    quantity: l.quantity,
    unit: l.unit || null,
    unitPriceYen: l.unitPriceYen,
    amountYen: l.amountYen,
  }));

  const supabase = await createClient();
  let pdf: Buffer;
  try {
    const result = await generateQuotePdf({
      docNumber: doc.estimateNo ?? doc.id.slice(0, 8),
      title: doc.title,
      issueDate: doc.issueDate,
      expiryDate: doc.expiryDate ?? undefined,
      siteAddress: doc.siteAddress || undefined,
      workPeriod: workPeriodText(doc.workStart, doc.workEnd) || undefined,
      customer: { name: doc.customerName, honorific: "御中", address: doc.customerAddress || undefined },
      company: toCompanyInfo(doc.company, { name: doc.staffName }),
      items,
      subtotalYen: doc.subtotalYen,
      taxRate: doc.taxRate,
      taxYen: doc.taxYen,
      totalYen: doc.totalYen,
      note: doc.note || undefined,
      selectedStamps,
      printCompanyStamp: doc.printCompanyStamp,
      printStaffInfo: doc.printStaffInfo,
      printCompanyContact: doc.printCompanyContact,
    });
    pdf = result.buffer;
    const warnings = result.warnings;
    await supabase.from("pdf_generation_log").insert({
      tenant_id: session.tenantId,
      doc_type: "estimate",
      doc_id: id,
      generated_by: session.userId,
      status: warnings.length > 0 ? "warning" : "ok",
      warnings: warnings.length > 0 ? warnings : null,
    });
    await supabase.from("audit_log").insert({
      tenant_id: session.tenantId,
      actor_id: session.userId,
      action: "estimate.pdf_generated",
      target_type: "estimate",
      target_id: id,
      diff: { warnings },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(JSON.stringify({ event: "estimate.pdf_failed", tenant_id: session.tenantId, estimate_id: id, message }));
    await supabase.from("pdf_generation_log").insert({
      tenant_id: session.tenantId,
      doc_type: "estimate",
      doc_id: id,
      generated_by: session.userId,
      status: "error",
      error_message: message,
    });
    return NextResponse.json({ error: "PDF 生成に失敗しました" }, { status: 500 });
  }

  const filename = `quote-${doc.estimateNo ?? id.slice(0, 8)}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
