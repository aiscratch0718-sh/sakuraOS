-- =========================================
-- 0020_estimate_contract.sql
-- 契約の記録(見積 → 契約書 → 受注)
--
-- 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「4. 契約書」
-- 畠中様の了承(2026-12-06): 条文はデモのサンプル 4 条で作る(雛形が届いたら差し替え)/
--   受注にしたとき、見積に案件が無ければ同じ処理の中で案件を作る(あれば請負金額と工期を合わせる)/
--   支払条件はデモの 4 つから選び、手入力もできる / 契約書はブラウザの印刷(PDF は条文が決まってから)
--
-- 設計方針:
--   1. 追加のみ。既存の列・データは変更しない。
--   2. 見積書の表に 契約日・支払条件 の 2 列を足す(見積 1 件 = 契約 1 件)。
--   3. 契約の記録は関数 record_estimate_contract で行う。見積の更新(契約日・支払条件・状態を「受注」)・
--      案件の作成または更新・監査ログを 1 トランザクションで行い、途中で失敗したら全部取り消す。
--   4. 何度実行しても案件は 1 件のまま(2 回目からは、紐づいた案件を更新する)。
--   5. 案件の請負金額は、見積の税抜金額(小計)にする(案件一覧の「請負金額(税抜)」と同じ扱い)。
--
-- 適用状況: 2026-12-06 に本番(SakuraOS)へ適用済み(名前 estimate_contract)
--
-- 既存依存: public.estimates / public.projects / public.audit_log / public.user_tenant_id() / public.user_role()
-- =========================================

alter table public.estimates
  add column if not exists contract_date date,
  add column if not exists payment_terms text;

alter table public.estimates drop constraint if exists estimates_payment_terms_length;
alter table public.estimates add constraint estimates_payment_terms_length check (char_length(payment_terms) <= 100);

comment on column public.estimates.contract_date is '契約日(契約を記録したとき)';
comment on column public.estimates.payment_terms is '支払条件(例: 完成引渡し時に全額)';

-- =========================================
-- record_estimate_contract: 契約を記録して受注にする
-- 戻り値: { estimate_id, project_id, project_created }
-- =========================================
create or replace function public.record_estimate_contract(p_estimate_id uuid, p_contract_date date, p_payment_terms text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant   uuid := public.user_tenant_id();
  v_role     text := public.user_role()::text;
  v_terms    text := btrim(coalesce(p_payment_terms, ''));
  v_est      record;
  v_project  uuid;
  v_created  boolean := false;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '契約を記録する権限がありません' using errcode = '42501';
  end if;
  if p_contract_date is null then
    raise exception '契約日を入れてください' using errcode = '22023';
  end if;
  if v_terms = '' then
    raise exception '支払条件を入れてください' using errcode = '22023';
  end if;
  if char_length(v_terms) > 100 then
    raise exception '支払条件は 100 文字までです' using errcode = '22023';
  end if;

  select e.id, e.project_id, e.customer_id, e.title, e.site_address, e.work_start_date, e.work_end_date, e.subtotal_cents, e.staff_id
    into v_est
  from public.estimates e
  where e.id = p_estimate_id and e.tenant_id = v_tenant
  for update;
  if v_est.id is null then
    raise exception '見積が見つかりません' using errcode = '23503';
  end if;

  v_project := v_est.project_id;
  if v_project is not null and not exists (select 1 from public.projects p where p.id = v_project and p.tenant_id = v_tenant) then
    -- 紐づいた案件が見えない(他のテナント等)ときは、新しく作り直す
    v_project := null;
  end if;

  if v_project is null then
    insert into public.projects (tenant_id, customer_id, name, status, contract_amount_cents, started_at, ended_at, site_address, manager_id)
    values (v_tenant, v_est.customer_id, left(v_est.title, 120), 'active', v_est.subtotal_cents,
            v_est.work_start_date, v_est.work_end_date, left(v_est.site_address, 200), v_est.staff_id)
    returning id into v_project;
    v_created := true;
  else
    update public.projects
    set contract_amount_cents = v_est.subtotal_cents,
        started_at = coalesce(v_est.work_start_date, started_at),
        ended_at = coalesce(v_est.work_end_date, ended_at),
        -- 見積中だった案件は、受注したので「受注・工事中」にする
        status = case when status = 'estimate' then 'active' else status end,
        updated_at = now()
    where id = v_project and tenant_id = v_tenant;
  end if;

  update public.estimates
  set contract_date = p_contract_date,
      payment_terms = v_terms,
      status = 'accepted',
      project_id = v_project,
      updated_at = now()
  where id = p_estimate_id and tenant_id = v_tenant;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'estimate.contracted', 'estimate', p_estimate_id,
          jsonb_build_object('contract_date', p_contract_date, 'payment_terms', v_terms, 'project_id', v_project, 'project_created', v_created,
                             'amount_yen', v_est.subtotal_cents / 100));
  if v_created then
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
    values (v_tenant, auth.uid(), 'project.created', 'project', v_project,
            jsonb_build_object('name', left(v_est.title, 120), 'from_estimate', p_estimate_id));
  end if;

  return jsonb_build_object('estimate_id', p_estimate_id, 'project_id', v_project, 'project_created', v_created);
end;
$$;

comment on function public.record_estimate_contract(uuid, date, text) is
  '契約を記録して見積を受注にする。案件が無ければ作り、あれば請負金額と工期を合わせる。監査ログも同じトランザクションで';

revoke all on function public.record_estimate_contract(uuid, date, text) from public, anon;
grant execute on function public.record_estimate_contract(uuid, date, text) to authenticated;
