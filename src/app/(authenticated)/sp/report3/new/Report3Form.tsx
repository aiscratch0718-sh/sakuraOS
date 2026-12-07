"use client";

import { useActionState, useMemo, useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { submitReport3 } from "@/features/report3/actions/submit";
import { createClient } from "@/lib/supabase/client";
import type { Report3Result } from "@/features/report3/schemas";

type Project = { id: string; name: string };
type Classification = {
  l1: string;
  l2: string;
  l3: string;
  display_order: number;
};

type RowDraft = {
  id: string;
  l1: string;
  l2: string;
  l3: string;
  hours: number;
  memo: string;
  photo_url: string;
  photo_lat: number | "";
  photo_lng: number | "";
  photo_taken_at: string;
  isUploading?: boolean;
  uploadError?: string;
};

const initialResult: Report3Result = { ok: false };

export function Report3Form({
  projects,
  classifications,
  tenantId,
}: {
  projects: Project[];
  classifications: Classification[];
  tenantId: string;
}) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(submitReport3, initialResult);

  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? "");
  const [workDate, setWorkDate] = useState<string>(todayInTokyo());
  const [rows, setRows] = useState<RowDraft[]>([newRow()]);
  const [idempotencyKey] = useState<string>(() => crypto.randomUUID());

  const l1Options = useMemo(
    () => Array.from(new Set(classifications.map((c) => c.l1))),
    [classifications],
  );

  const l2OptionsFor = (l1: string) =>
    Array.from(new Set(classifications.filter((c) => c.l1 === l1).map((c) => c.l2)));

  const l3OptionsFor = (l1: string, l2: string) =>
    classifications.filter((c) => c.l1 === l1 && c.l2 === l2).map((c) => c.l3);

  const totalHours = rows.reduce((s, r) => s + (Number(r.hours) || 0), 0);

  useEffect(() => {
    if (state.ok) {
      // 出した内容をその場で確かめられるよう、日報の画面へ進む(前は何も出さずにホームへ戻っていた)
      router.push(state.reportId ? `/sp/report3/${state.reportId}?submitted=1` : "/sp/home");
      router.refresh();
    }
  }, [state, router]);

  function updateRow(id: string, patch: Partial<RowDraft>) {
    setRows((rows) =>
      rows.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if (patch.l1 !== undefined && patch.l1 !== r.l1) {
          next.l2 = "";
          next.l3 = "";
        }
        if (patch.l2 !== undefined && patch.l2 !== r.l2) {
          next.l3 = "";
        }
        return next;
      }),
    );
  }

  function addRow() {
    if (rows.length >= 10) return;
    setRows((rows) => [...rows, newRow()]);
  }

  function removeRow(id: string) {
    setRows((rows) => (rows.length === 1 ? rows : rows.filter((r) => r.id !== id)));
  }

  function handleSubmit(formData: FormData) {
    formData.set("projectId", projectId);
    formData.set("workDate", workDate);
    formData.set("idempotencyKey", idempotencyKey);
    formData.set(
      "rows",
      JSON.stringify(
        rows.map(({ id, isUploading, uploadError, ...rest }) => {
          void id;
          void isUploading;
          void uploadError;
          return rest;
        }),
      ),
    );
    return formAction(formData);
  }

  if (projects.length === 0) {
    return (
      <div className="panel-pad bg-amber-bg/50 border-amber/30 text-[12px] text-ink-2">
        現場(プロジェクト)が登録されていません。事務にお問い合わせください。
      </div>
    );
  }

  const anyUploading = rows.some((r) => r.isUploading);

  return (
    <form action={handleSubmit} className="space-y-4">
      {!state.ok && state.formError && (
        <div
          role="alert"
          className="px-3 py-2.5 rounded-btn bg-red-bg border border-red/30 text-red text-[12px] font-bold"
        >
          {state.formError}
        </div>
      )}

      {/* 現場 + 日付 */}
      <div className="panel-pad space-y-3">
        <div>
          <label htmlFor="projectId" className="block text-[12px] font-bold text-ink-2 mb-1">
            現場
          </label>
          <select
            id="projectId"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="input"
            required
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="workDate" className="block text-[12px] font-bold text-ink-2 mb-1">
            作業日
          </label>
          <input
            id="workDate"
            type="date"
            value={workDate}
            onChange={(e) => setWorkDate(e.target.value)}
            className="input"
            required
          />
        </div>
      </div>

      {/* 作業行 */}
      <div className="space-y-3">
        {rows.map((row, idx) => (
          <fieldset key={row.id} className="panel-pad space-y-3">
            <legend className="px-2 text-[10px] font-bold text-ink-3 tracking-wider">
              行 {idx + 1}
            </legend>

            <div>
              <label className="block text-[11px] font-bold text-ink-2 mb-1">
                大分類
              </label>
              <select
                value={row.l1}
                onChange={(e) => updateRow(row.id, { l1: e.target.value })}
                className="input"
                required
              >
                <option value="">選択してください</option>
                {l1Options.map((l1) => (
                  <option key={l1} value={l1}>
                    {l1}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-ink-2 mb-1">
                中分類
              </label>
              <select
                value={row.l2}
                onChange={(e) => updateRow(row.id, { l2: e.target.value })}
                className="input"
                disabled={!row.l1}
                required
              >
                <option value="">選択してください</option>
                {row.l1 &&
                  l2OptionsFor(row.l1).map((l2) => (
                    <option key={l2} value={l2}>
                      {l2}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-ink-2 mb-1">
                小分類
              </label>
              <select
                value={row.l3}
                onChange={(e) => updateRow(row.id, { l3: e.target.value })}
                className="input"
                disabled={!row.l2}
                required
              >
                <option value="">選択してください</option>
                {row.l1 &&
                  row.l2 &&
                  l3OptionsFor(row.l1, row.l2).map((l3) => (
                    <option key={l3} value={l3}>
                      {l3}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="flex items-center justify-between text-[11px] font-bold text-ink-2 mb-1">
                <span>作業時間</span>
                <span className="text-blue text-[14px]">{row.hours} h</span>
              </label>
              <input
                type="range"
                min="0.5"
                max="12"
                step="0.5"
                value={row.hours}
                onChange={(e) => updateRow(row.id, { hours: Number(e.target.value) })}
                className="w-full accent-blue"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-ink-2 mb-1">
                メモ(任意)
              </label>
              <textarea
                value={row.memo}
                onChange={(e) => updateRow(row.id, { memo: e.target.value })}
                rows={2}
                className="input"
              />
            </div>

            <PhotoGpsField
              row={row}
              tenantId={tenantId}
              onChange={(patch) => updateRow(row.id, patch)}
            />

            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => removeRow(row.id)}
                className="text-[11px] text-red underline font-bold"
              >
                この行を削除
              </button>
            )}
          </fieldset>
        ))}
      </div>

      {rows.length < 10 && (
        <button
          type="button"
          onClick={addRow}
          className="w-full py-2.5 border-2 border-dashed border-line rounded-panel text-[12px] font-bold text-ink-2 hover:border-blue hover:text-blue transition-colors"
        >
          + もう1行追加
        </button>
      )}

      {/* 合計 */}
      <div
        className={`text-[13px] font-bold px-3 py-2 rounded-btn ${
          totalHours > 8 ? "bg-amber-bg text-amber" : "bg-blue-bg text-blue"
        }`}
      >
        合計: {totalHours} 時間
        {totalHours > 8 && (
          <div className="text-[11px] mt-1 font-medium">
            8時間を超えています(現場リーダー承認が必要になります)
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={isPending || anyUploading}
        className="btn-primary w-full py-3 text-[15px]"
      >
        {isPending ? "保存中..." : anyUploading ? "写真アップロード中..." : "提出する"}
      </button>
    </form>
  );
}

/**
 * 写真 + GPS 添付。スマホ実機ならカメラ起動 → ファイル選択 → 自動で GPS 取得 →
 * Supabase Storage(`report3-photos` バケット)へアップロード → URL を行に保存。
 */
function PhotoGpsField({
  row,
  tenantId,
  onChange,
}: {
  row: RowDraft;
  tenantId: string;
  onChange: (patch: Partial<RowDraft>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    onChange({ isUploading: true, uploadError: undefined });

    try {
      // GPS 取得(失敗してもアップロードは続行)
      let lat: number | "" = "";
      let lng: number | "" = "";
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          if (!navigator.geolocation) {
            reject(new Error("位置情報が利用できません"));
            return;
          }
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 8000,
          });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {
        // GPS 取れなくてもアップロードは続行
      }

      // アップロード(tenant_id でディレクトリを区切ることで Storage RLS が効く)
      const supabase = createClient();
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${tenantId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage
        .from("report3-photos")
        .upload(path, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || "image/jpeg",
        });

      if (error) {
        onChange({ isUploading: false, uploadError: error.message });
        return;
      }

      const { data: signed } = await supabase.storage
        .from("report3-photos")
        .createSignedUrl(path, 60 * 60 * 24 * 365); // 1 年

      onChange({
        isUploading: false,
        uploadError: undefined,
        photo_url: signed?.signedUrl ?? "",
        photo_lat: lat,
        photo_lng: lng,
        photo_taken_at: new Date().toISOString(),
      });
    } catch (err) {
      onChange({
        isUploading: false,
        uploadError: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <div>
      <label className="block text-[11px] font-bold text-ink-2 mb-1">
        現場の写真 + GPS(任意)
      </label>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFile}
        className="hidden"
      />

      {row.photo_url ? (
        <div className="flex items-center gap-2 p-2 bg-teal-bg/40 border border-teal/30 rounded-btn">
          <Camera aria-hidden className="h-4 w-4 text-teal" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-bold text-teal">添付済み</div>
            {row.photo_lat !== "" && row.photo_lng !== "" && (
              <div className="text-[10px] text-ink-3 truncate">
                GPS: {Number(row.photo_lat).toFixed(5)},{" "}
                {Number(row.photo_lng).toFixed(5)}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              onChange({
                photo_url: "",
                photo_lat: "",
                photo_lng: "",
                photo_taken_at: "",
              })
            }
            className="text-[10px] text-red underline font-bold"
          >
            削除
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={row.isUploading}
          className="w-full py-2 border-2 border-dashed border-line rounded-btn text-[11px] font-bold text-ink-2 hover:border-blue hover:text-blue transition-colors disabled:opacity-50"
        >
          {row.isUploading ? (
            "アップロード中..."
          ) : (
            <span className="inline-flex items-center justify-center gap-1.5">
              <Camera aria-hidden className="h-4 w-4" />
              写真を撮る / 選ぶ
            </span>
          )}
        </button>
      )}

      {row.uploadError && (
        <p role="alert" className="mt-1 text-[11px] text-red font-bold">
          {row.uploadError}
        </p>
      )}
    </div>
  );
}

function newRow(): RowDraft {
  return {
    id: crypto.randomUUID(),
    l1: "",
    l2: "",
    l3: "",
    hours: 4,
    memo: "",
    photo_url: "",
    photo_lat: "",
    photo_lng: "",
    photo_taken_at: "",
  };
}

function todayInTokyo(): string {
  const tokyo = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }),
  );
  const y = tokyo.getFullYear();
  const m = String(tokyo.getMonth() + 1).padStart(2, "0");
  const d = String(tokyo.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
