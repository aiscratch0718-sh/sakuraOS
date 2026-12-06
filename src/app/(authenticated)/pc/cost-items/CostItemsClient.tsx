"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Download, FileSpreadsheet, FlaskConical, Search, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { importCostItems } from "@/features/cost-items/actions";
import {
  COST_FIELD_LABEL,
  MAX_CSV_BYTES,
  changeRatePct,
  decodeCsvBytes,
  diffCostRows,
  formatChangePct,
  readCostCsv,
  type BadRow,
  type CostDiff,
  type CostField,
  type CostRow,
} from "@/features/cost-items/csv";
import type { CostImportLog, CostItem } from "@/features/cost-items/queries";
import {
  SAMPLE_COLUMNS,
  SAMPLE_CSV_DOWNLOAD_NAME,
  SAMPLE_CSV_PATH,
  SAMPLE_CSV_ROW_COUNT,
  SAMPLE_PREVIEW_ROWS,
} from "@/features/cost-items/sample";

/** 取り込み前の確認の内容 */
type Preview = {
  fileName: string;
  encoding: string;
  header: string[];
  mapping: Record<CostField, number | null>;
  rows: CostRow[];
  bad: BadRow[];
  diff: CostDiff;
};

const yen = (n: number) => `¥${n.toLocaleString("ja-JP", { maximumFractionDigits: 2 })}`;
const dateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const CHANGED_ROWS_SHOWN = 200;
const BAD_ROWS_SHOWN = 20;

export function CostItemsClient({
  items,
  lastImport,
  truncated,
  tableMissing,
}: {
  items: CostItem[];
  lastImport: CostImportLog | null;
  truncated: boolean;
  tableMissing: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [saving, startSaving] = useTransition();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const currentCosts = useMemo(() => new Map(items.map((i) => [i.code, i.costYen])), [items]);
  const categories = useMemo(() => [...new Set(items.map((i) => i.category))].sort((a, b) => a.localeCompare(b, "ja")), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (i) =>
        (category === "all" || i.category === category) &&
        (!q || `${i.code} ${i.name} ${i.spec} ${i.supplier}`.toLowerCase().includes(q)),
    );
  }, [items, query, category]);

  async function readFile(file: File) {
    setError(null);
    setNotice(null);
    setPreview(null);
    if (file.size > MAX_CSV_BYTES) {
      setError(`ファイルが大きすぎます(${Math.round(MAX_CSV_BYTES / 1024 / 1024)}MB まで)。分けて取り込んでください。`);
      return;
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      setError("ファイルを読み込めませんでした。CSV ファイルか確認してください。");
      return;
    }
    showPreview(file.name, bytes);
  }

  /** 見本の CSV を、実際のファイルと同じ手順で読み込んで「取り込み内容の確認」まで進める(まだ保存はしない) */
  async function trySample() {
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      const res = await fetch(SAMPLE_CSV_PATH, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      showPreview(SAMPLE_CSV_DOWNLOAD_NAME, await res.arrayBuffer());
    } catch {
      setError("見本の CSV を読み込めませんでした。時間をおいてもう一度お試しください。");
    }
  }

  function showPreview(fileName: string, bytes: ArrayBuffer) {
    let decoded: ReturnType<typeof decodeCsvBytes>;
    try {
      decoded = decodeCsvBytes(bytes);
    } catch {
      setError("ファイルを読み込めませんでした。CSV ファイルか確認してください。");
      return;
    }
    const parsed = readCostCsv(decoded.text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setPreview({
      fileName,
      encoding: decoded.encoding,
      header: parsed.header,
      mapping: parsed.mapping,
      rows: parsed.rows,
      bad: parsed.bad,
      diff: diffCostRows(parsed.rows, currentCosts),
    });
  }

  function confirmImport() {
    if (!preview) return;
    setError(null);
    startSaving(async () => {
      const res = await importCostItems({ fileName: preview.fileName, rows: preview.rows });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      setNotice(`原価表を更新しました(${res.rowCount} 行。新しい材料 ${res.newCount} 件・単価の改定 ${res.changedCount} 件)。`);
      router.refresh();
    });
  }

  function cancelPreview() {
    setPreview(null);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <main className="flex flex-1 flex-col gap-3 px-4 py-3">
        <PageHeader
          breadcrumbs={[{ label: "ホーム", href: "/pc/home" }, { label: "原価表" }]}
          icon={FileSpreadsheet}
          title="原価表"
          subtitle={
            lastImport
              ? `仕入先から届いた原価表 CSV を取り込むと、見積の材料選びに使えます。最終取込 ${dateTime.format(new Date(lastImport.createdAt))}${
                  lastImport.importedBy ? `(${lastImport.importedBy})` : ""
                }・${items.length.toLocaleString("ja-JP")} 品目`
              : "仕入先から届いた原価表 CSV を取り込むと、見積の材料選びに使えます。まだ取り込みはありません。"
          }
        />

        {tableMissing && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>原価表を保存する場所が、まだデータベースに用意されていません(migration 0017 が未適用)。適用されるまで取り込みはできません。</span>
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-800">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}
        {notice && (
          <p role="status" className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
            <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>{notice}</span>
          </p>
        )}

        <section aria-labelledby="import-title" className="rounded-lg border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 id="import-title" className="mb-2 text-[14px] font-black text-slate-950">
            CSV を取り込む
          </h2>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file && !tableMissing) void readFile(file);
            }}
            className={`rounded-lg border-2 border-dashed px-4 py-5 text-center transition-colors ${
              dragOver ? "border-blue-600 bg-blue-50" : "border-slate-300 bg-slate-50"
            }`}
          >
            <p className="mb-2 text-[12px] text-slate-700">ここに CSV ファイルをドラッグ、または</p>
            <button
              type="button"
              disabled={tableMissing || saving}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden />
              ファイルを選ぶ
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              tabIndex={-1}
              aria-label="原価表の CSV ファイル"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
              }}
            />
            <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
              Shift_JIS / UTF-8 のどちらの CSV も自動で判別します。1 行目を見出しとして読み、
              「品番・品名・規格・単位・仕入単価・分類・仕入先」にあたる列を探します(品名と仕入単価は必須)。
              <br />
              品番が同じ材料は上書き、無い材料は追加します。CSV に載っていない材料は消しません。
            </p>
          </div>

          <SampleCsv onTry={() => void trySample()} disabled={tableMissing || saving} />

          {preview && (
            <div className="mt-4" aria-live="polite">
              <h3 className="mb-2 text-[13px] font-black text-slate-950">
                取り込み内容の確認
                <span className="ml-2 text-[11px] font-normal text-slate-600">
                  {preview.fileName}({preview.encoding})
                </span>
              </h3>
              <ul className="mb-3 flex flex-wrap gap-1.5" aria-label="列の対応">
                {(Object.keys(COST_FIELD_LABEL) as CostField[]).map((key) => {
                  const index = preview.mapping[key];
                  return (
                    <li
                      key={key}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        index !== null ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {COST_FIELD_LABEL[key]} → {index !== null ? preview.header[index] : "なし"}
                    </li>
                  );
                })}
              </ul>
              <dl className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                <Stat label="取り込む行" value={preview.rows.length} tone="blue" />
                <Stat label="新しい材料" value={preview.diff.added.length} tone="emerald" />
                <Stat label="単価が変わる材料" value={preview.diff.changed.length} tone="amber" />
                <Stat label="読めなかった行" value={preview.bad.length} tone={preview.bad.length > 0 ? "rose" : "slate"} />
              </dl>

              {preview.bad.length > 0 && (
                <div className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900">
                  <p className="mb-1 font-bold">次の行は取り込みません(CSV を直してから、もう一度取り込めます)</p>
                  <ul className="list-disc pl-5">
                    {preview.bad.slice(0, BAD_ROWS_SHOWN).map((b) => (
                      <li key={b.line}>
                        {b.line} 行目: {b.reason}
                      </li>
                    ))}
                  </ul>
                  {preview.bad.length > BAD_ROWS_SHOWN && <p className="mt-1">ほか {preview.bad.length - BAD_ROWS_SHOWN} 行</p>}
                </div>
              )}

              {preview.diff.changed.length > 0 && (
                <div className="mb-3 overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-[12px]">
                    <caption className="sr-only">単価が変わる材料</caption>
                    <thead className="bg-slate-50 text-[11px] text-slate-600">
                      <tr>
                        <Th>品番</Th>
                        <Th>品名・規格</Th>
                        <Th right>現在</Th>
                        <Th right>新単価</Th>
                        <Th right>変動</Th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.diff.changed.slice(0, CHANGED_ROWS_SHOWN).map((c) => (
                        <tr key={c.row.code}>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px] text-slate-700">{c.row.code}</td>
                          <td className="px-2 py-1.5 text-slate-900">
                            {c.row.name} <span className="text-slate-600">{c.row.spec}</span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-700">{yen(c.oldYen)}</td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums text-slate-950">{yen(c.row.costYen)}</td>
                          <td
                            className={`whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums ${
                              c.changePct > 0 ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            <span className="sr-only">{c.changePct > 0 ? "値上がり " : "値下がり "}</span>
                            {c.changePct > 0 ? "▲" : "▼"} {formatChangePct(c.changePct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.diff.changed.length > CHANGED_ROWS_SHOWN && (
                    <p className="border-t border-slate-200 px-2 py-1.5 text-[11px] text-slate-600">
                      ほか {preview.diff.changed.length - CHANGED_ROWS_SHOWN} 件(取り込みはすべて行います)
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={confirmImport}
                  disabled={saving}
                  className="rounded-md bg-emerald-700 px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
                >
                  {saving ? "更新しています…" : "この内容で原価表を更新する"}
                </button>
                <button
                  type="button"
                  onClick={cancelPreview}
                  disabled={saving}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
                >
                  やめる
                </button>
                <span className="text-[11px] text-slate-600">作成済みの見積の原価は、自動では変わりません。</span>
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="list-title" className="rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
            <h2 id="list-title" className="text-[14px] font-black text-slate-950">
              原価表
            </h2>
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-900">{shown.length.toLocaleString("ja-JP")} 件</span>
            <div className="relative ml-auto w-full max-w-[280px]">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="品番・品名・規格・仕入先で検索"
                placeholder="品番・品名で検索"
                className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-7 pr-2 text-[12px] focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
          {categories.length > 0 && (
            <div role="group" aria-label="分類で絞り込む" className="flex flex-wrap gap-1.5 px-4 pt-3">
              {["all", ...categories].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={`rounded-full border px-3 py-1 text-[12px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    category === c ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {c === "all" ? "すべて" : c}
                </button>
              ))}
            </div>
          )}
          {truncated && (
            <p role="note" className="mx-4 mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              材料が多いため、一部だけ表示しています。
            </p>
          )}
          <div className="overflow-x-auto p-4 pt-3">
            <table className="w-full text-[12px]">
              <caption className="sr-only">原価表の材料</caption>
              <thead className="bg-slate-50 text-[11px] text-slate-600">
                <tr>
                  <Th>品番</Th>
                  <Th>品名</Th>
                  <Th>規格</Th>
                  <Th>単位</Th>
                  <Th right>仕入単価</Th>
                  <Th>分類</Th>
                  <Th>仕入先</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((i) => {
                  const pct = i.changedInLastImport && i.previousCostYen !== null ? changeRatePct(i.previousCostYen, i.costYen) : null;
                  return (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px] text-slate-700">{i.code}</td>
                      <td className="px-2 py-1.5 font-bold text-slate-900">
                        {i.name}
                        {pct !== null && (
                          <span
                            className="ml-1.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900"
                            title={`前の単価 ${yen(i.previousCostYen!)}`}
                          >
                            改定 {formatChangePct(pct)}
                          </span>
                        )}
                        {i.isNew && (
                          <span className="ml-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">新規</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-slate-700">{i.spec || "—"}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">{i.unit}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums text-slate-950">{yen(i.costYen)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">{i.category}</td>
                      <td className="px-2 py-1.5 text-slate-700">{i.supplier || "—"}</td>
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-2 py-10 text-center text-[12px] text-slate-600">
                      {items.length === 0
                        ? "まだ材料がありません。上の「CSV を取り込む」から、仕入先の原価表を取り込んでください。"
                        : "条件に合う材料がありません。検索や分類を変えてください。"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

/** 「どんな CSV を取り込むのか」の見本(列の意味・見本の行・ダウンロード・見本で試す) */
function SampleCsv({ onTry, disabled }: { onTry: () => void; disabled: boolean }) {
  return (
    <section aria-labelledby="sample-title" className="mt-4 rounded-lg border border-slate-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <h3 id="sample-title" className="text-[13px] font-black text-slate-950">
          取り込む CSV の形(見本)
        </h3>
        <span className="text-[11px] text-slate-600">
          仕入先の原価表を、1 行目に見出し・2 行目から 1 材料 1 行で並べたファイルです。Excel なら「CSV」形式で保存したもの。
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onTry}
            disabled={disabled}
            className="inline-flex items-center gap-1.5 rounded-md border border-blue-700 bg-white px-3 py-1.5 text-[12px] font-bold text-blue-800 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FlaskConical className="h-4 w-4" aria-hidden />
            見本の CSV で試す
          </button>
          <a
            href={SAMPLE_CSV_PATH}
            download={SAMPLE_CSV_DOWNLOAD_NAME}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Download className="h-4 w-4" aria-hidden />
            見本の CSV をダウンロード
          </a>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <caption className="sr-only">原価表 CSV の見本(列の名前と、中身の例)</caption>
          <thead>
            <tr className="bg-white">
              {SAMPLE_COLUMNS.map((c) => (
                <th
                  key={c.field}
                  scope="col"
                  className={`whitespace-nowrap border-b border-slate-200 px-2 pb-1 pt-2 align-bottom ${c.field === "cost" ? "text-right" : "text-left"}`}
                >
                  <span className="block font-mono text-[12px] font-bold text-slate-950">{COST_FIELD_LABEL[c.field]}</span>
                  <span className={`block text-[10px] font-bold ${c.required ? "text-rose-700" : "text-slate-500"}`}>
                    {c.note || " "}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono text-[11px] text-slate-800">
            {SAMPLE_PREVIEW_ROWS.map((row) => (
              <tr key={row[0]}>
                {row.map((v, i) => (
                  <td key={i} className={`whitespace-nowrap px-2 py-1 ${SAMPLE_COLUMNS[i]?.field === "cost" ? "text-right tabular-nums" : ""}`}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-200 px-3 py-2 text-[11px] text-slate-600">
        見本は {SAMPLE_CSV_ROW_COUNT} 品目(配管材・継手・保温材・バルブ・設備機器・雑材)。仕入単価は「¥」「,」付きや全角数字でも読めます。
        列の名前が少し違っても(例: 「商品名」「仕切価格」)自動で対応します。「見本の CSV で試す」は確認画面まで進むだけで、
        「この内容で原価表を更新する」を押すまで保存はされません。
      </p>
    </section>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return (
    <th scope="col" className={`whitespace-nowrap px-2 py-2 font-bold ${right ? "text-right" : "text-left"}`}>
      {children}
    </th>
  );
}

const TONE: Record<string, string> = {
  blue: "border-t-blue-600",
  emerald: "border-t-emerald-600",
  amber: "border-t-amber-500",
  rose: "border-t-rose-600",
  slate: "border-t-slate-300",
};

function Stat({ label, value, tone }: { label: string; value: number; tone: keyof typeof TONE }) {
  return (
    <div className={`rounded-md border border-slate-200 border-t-[3px] bg-white px-3 py-2 ${TONE[tone]}`}>
      <dt className="text-[11px] text-slate-600">{label}</dt>
      <dd className="text-[20px] font-black tabular-nums leading-tight text-slate-950">{value.toLocaleString("ja-JP")}</dd>
    </div>
  );
}
