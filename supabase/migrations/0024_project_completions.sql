-- =========================================
-- 0024_project_completions.sql
-- 完工の比較(見積時・実行予算・施工中の見込み・実績 の 4 時点)と、最終原価の確定
--
-- 出典: さくら株式会社様への提案資料「予実原価管理」の「④ 完工: 最終原価と実績粗利 / 4 時点の比較 / 粗利率の動き」
-- 畠中様の指示(2026-12-07): 「完工の比較」を作る
--
-- 設計方針:
--   1. 既存のデータは変えない。足すのは 表 2 つ・列 1 つ・関数 3 つ。直すのは関数 1 つ(save_project_forecast)。
--   2. 「最終原価を確定する」と、その時点の 4 つの数字を写して固定する(project_completions / project_completion_lines)。
--      確定する数字は画面から受け取らない。関数の中で、元のデータから数え直す。
--   3. 施工中の見込みは、残りの見込みを保存した時点の「完成時の予想(発生済み + 残り)」を残しておく
--      (project_cost_forecasts.forecast_yen。完工の時点で数え直すと、実績と同じになってしまうため)。
--      この列ができる前に保存した見込みは null のまま(画面では「—」)。もう一度保存すると入る。
--   4. 数え方は、予実の画面(src/features/project-actuals/calc.ts)と同じ:
--        実行予算   = 確定した最新の版(無ければ作成中の版)。原価 = 数量 × 原価単価(行ごとに四捨五入)
--        労務費の実績 = 日報 × 時給 + 時給が無い人の分の概算(時間 ÷ 8 × 実行予算の労務単価の平均)
--        売上       = 受注金額(実行予算の版に写した額。無ければ案件の契約金額)+ 合意済みの追加請求
--   5. 確定は取り消せる(あとから請求が届いたとき)。確定・取り消しとも監査ログに残す。2 回押しても結果は同じ。
--
-- 適用状況: 2026-12-07 に本番(SakuraOS)へ適用済み(名前 project_completions)
--
-- 既存依存: 0021(project_budgets / project_budget_lines)/ 0022(project_cost_forecasts / save_project_forecast)/
--           0023(project_change_orders)/ public.projects / public.profiles / public.report3_entries / public.report3_rows /
--           public.supplier_invoices / public.receipts / public.tenants / public.audit_log /
--           public.user_tenant_id() / public.user_role()
-- =========================================

alter table public.project_cost_forecasts
  add column if not exists forecast_yen numeric(14,0) check (forecast_yen >= 0);

comment on column public.project_cost_forecasts.forecast_yen is
  '保存した時点の「完成時の予想」(発生済み + 残りの見込み)。完工の比較の「施工中の見込み」に使う。0024 より前に保存した行は null';

-- =========================================
-- project_cost_points: 案件の、いまの数字をまとめて返す(中で使うだけ。画面からは呼べない)
-- 戻り値: {
--   has_budget, budget_version, contract_yen, agreed_billing_yen, labor_estimated_yen(労務費のうち概算),
--   categories: { labor|subcontract|material|expense: { estimate_yen, budget_yen, actual_yen } }
-- }
-- =========================================
create or replace function public.project_cost_points(p_project_id uuid, p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_budget_id  uuid;
  v_version    integer;
  v_contract   numeric;
  v_rate       numeric;
  v_labor      record;
  v_sup        record;
  v_receipts   numeric;
  v_agreed     numeric;
  v_est_labor  numeric := 0;
  v_cats       jsonb;
begin
  select b.id, b.version, b.contract_amount_yen into v_budget_id, v_version, v_contract
  from public.project_budgets b
  where b.project_id = p_project_id and b.tenant_id = p_tenant
  order by (b.status = 'confirmed') desc, b.version desc
  limit 1;

  if v_budget_id is null then
    select round(coalesce(p.contract_amount_cents, 0) / 100.0) into v_contract
    from public.projects p where p.id = p_project_id and p.tenant_id = p_tenant;
  end if;

  select case when sum(l.qty) > 0 then round(sum(l.qty * l.unit_cost_yen) / sum(l.qty)) end into v_rate
  from public.project_budget_lines l
  where l.budget_id = v_budget_id and l.category = 'labor' and l.qty > 0;

  select coalesce(sum(u.hours * u.rate_cents / 100.0) filter (where u.rate_cents > 0), 0) as rated_yen,
         coalesce(sum(u.hours) filter (where u.rate_cents is null or u.rate_cents <= 0), 0) as unrated_hours
    into v_labor
  from (
    select e.user_id, sum(r.hours) as hours, max(pr.hourly_rate_cents) as rate_cents
    from public.report3_entries e
    join public.report3_rows r on r.entry_id = e.id
    left join public.profiles pr on pr.id = e.user_id
    where e.project_id = p_project_id and e.tenant_id = p_tenant and e.rejected_at is null
    group by e.user_id
  ) u;
  if v_rate is not null and v_rate > 0 then
    v_est_labor := round(greatest(v_labor.unrated_hours, 0) / 8.0 * v_rate);
  end if;

  select coalesce(sum(s.amount_yen) filter (where s.invoice_type = 'subcontractor'), 0) as subcontract_yen,
         coalesce(sum(s.amount_yen) filter (where s.invoice_type = 'material'), 0) as material_yen,
         coalesce(sum(s.amount_yen) filter (where s.invoice_type in ('lease', 'misc')), 0) as expense_yen
    into v_sup
  from public.supplier_invoices s
  where s.project_id = p_project_id and s.tenant_id = p_tenant;

  select coalesce(sum(c.amount_yen), 0) into v_receipts
  from public.receipts c
  where c.project_id = p_project_id and c.tenant_id = p_tenant
    and coalesce(c.reimbursement_status, '') <> 'rejected';

  select coalesce(sum(o.billing_yen), 0) into v_agreed
  from public.project_change_orders o
  where o.project_id = p_project_id and o.tenant_id = p_tenant and o.agreement_status = 'agreed';

  select jsonb_object_agg(a.category, jsonb_build_object(
           'estimate_yen', case when v_budget_id is null then null else coalesce(b.estimate_yen, 0) end,
           'budget_yen',   case when v_budget_id is null then null else coalesce(b.budget_yen, 0) end,
           'actual_yen',   a.actual_yen))
    into v_cats
  from (values
    ('labor',       round(v_labor.rated_yen::numeric) + v_est_labor),
    ('subcontract', round(v_sup.subcontract_yen::numeric)),
    ('material',    round(v_sup.material_yen::numeric)),
    ('expense',     round(v_sup.expense_yen::numeric) + round(v_receipts))
  ) as a(category, actual_yen)
  left join (
    select l.category,
           coalesce(sum(round(l.estimate_qty * l.estimate_unit_cost_yen))
                    filter (where l.estimate_qty is not null and l.estimate_unit_cost_yen is not null), 0) as estimate_yen,
           coalesce(sum(round(l.qty * l.unit_cost_yen)), 0) as budget_yen
    from public.project_budget_lines l
    where l.budget_id = v_budget_id
    group by l.category
  ) b on b.category = a.category;

  return jsonb_build_object(
    'has_budget', v_budget_id is not null,
    'budget_version', v_version,
    'contract_yen', coalesce(v_contract, 0),
    'agreed_billing_yen', round(v_agreed::numeric),
    'labor_estimated_yen', v_est_labor,
    'categories', v_cats
  );
end;
$$;

comment on function public.project_cost_points(uuid, uuid) is
  '案件のいまの数字(見積時・実行予算・発生済み・売上)をまとめて返す。ほかの関数の中で使うだけで、画面からは呼べない';

revoke all on function public.project_cost_points(uuid, uuid) from public, anon, authenticated;

-- =========================================
-- save_project_forecast(直す): 残りの見込みと一緒に、保存した時点の「完成時の予想」も残す
--   引数・戻り値・権限の確かめ方は 0022 と同じ。足したのは forecast_yen を入れる所だけ
-- =========================================
create or replace function public.save_project_forecast(p_project_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_count   integer;
  v_total   numeric;
  v_points  jsonb;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '見込みを保存する権限がありません' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.tenant_id = v_tenant) then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 4 then
    raise exception '見込みの形が正しくありません' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_rows);

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as x(category text, remaining_yen numeric, note text)
    where x.category is null or x.category not in ('labor', 'subcontract', 'material', 'expense')
       or x.remaining_yen is null or x.remaining_yen < 0 or x.remaining_yen > 99999999999
       or char_length(btrim(coalesce(x.note, ''))) > 200
  ) or (select count(distinct x.category) from jsonb_to_recordset(p_rows) as x(category text)) <> v_count then
    raise exception '見込みに、正しくない費目か数字があります' using errcode = '22023';
  end if;

  v_points := public.project_cost_points(p_project_id, v_tenant);

  insert into public.project_cost_forecasts (project_id, category, tenant_id, remaining_yen, forecast_yen, note, updated_by, updated_at)
  select p_project_id, x.category, v_tenant, round(x.remaining_yen),
         round(x.remaining_yen) + coalesce((v_points->'categories'->x.category->>'actual_yen')::numeric, 0),
         btrim(coalesce(x.note, '')), auth.uid(), now()
  from jsonb_to_recordset(p_rows) as x(category text, remaining_yen numeric, note text)
  on conflict (project_id, category) do update
    set remaining_yen = excluded.remaining_yen, forecast_yen = excluded.forecast_yen, note = excluded.note,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  select coalesce(sum(f.remaining_yen), 0) into v_total
  from public.project_cost_forecasts f where f.project_id = p_project_id;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_forecast.saved', 'project', p_project_id,
          jsonb_build_object('rows', p_rows, 'remaining_total_yen', v_total));

  return jsonb_build_object('project_id', p_project_id, 'remaining_total_yen', v_total);
end;
$$;

-- =========================================
-- 確定した数字の写し
-- =========================================
create table if not exists public.project_completions (
  project_id              uuid primary key references public.projects(id) on delete cascade,
  tenant_id               uuid not null references public.tenants(id),
  contract_yen            numeric(14,0) not null check (contract_yen >= 0),
  additional_billing_yen  numeric(14,0) not null default 0 check (additional_billing_yen >= 0),
  budget_version          integer,
  labor_estimated_yen     numeric(14,0) not null default 0 check (labor_estimated_yen >= 0),
  note                    text not null default '' check (char_length(note) <= 500),
  confirmed_by            uuid references public.profiles(id) on delete set null,
  confirmed_at            timestamptz not null default now()
);

comment on table public.project_completions is '完工のときに確定した数字(売上)。社内だけ(事務 / 管理者 / system)';
comment on column public.project_completions.contract_yen is '受注金額(税抜)';
comment on column public.project_completions.additional_billing_yen is '合意済みの追加請求(税抜)の合計';
comment on column public.project_completions.budget_version is '比べた実行予算の版(実行予算が無ければ null)';
comment on column public.project_completions.labor_estimated_yen is '労務費の実績のうち、時給が無く概算で入れた分';
comment on column public.project_completions.note is '振り返りのメモ(どこで差が出たか、次の見積に生かすこと)';

create table if not exists public.project_completion_lines (
  project_id    uuid not null references public.project_completions(project_id) on delete cascade,
  category      text not null check (category in ('labor', 'subcontract', 'material', 'expense')),
  tenant_id     uuid not null references public.tenants(id),
  estimate_yen  numeric(14,0) check (estimate_yen >= 0),
  budget_yen    numeric(14,0) check (budget_yen >= 0),
  forecast_yen  numeric(14,0) check (forecast_yen >= 0),
  final_yen     numeric(14,0) not null check (final_yen >= 0),
  primary key (project_id, category)
);

comment on table public.project_completion_lines is '完工のときに確定した、費目ごとの 4 時点の原価。社内だけ(事務 / 管理者 / system)';
comment on column public.project_completion_lines.estimate_yen is '見積時の原価(実行予算が無ければ null)';
comment on column public.project_completion_lines.budget_yen is '実行予算の原価(実行予算が無ければ null)';
comment on column public.project_completion_lines.forecast_yen is '施工中の見込み(最後に保存した「完成時の予想」。無ければ null)';
comment on column public.project_completion_lines.final_yen is '最終原価(確定した時点の実績)';

create index if not exists project_completions_tenant_idx on public.project_completions (tenant_id);
create index if not exists project_completion_lines_tenant_idx on public.project_completion_lines (tenant_id);

alter table public.project_completions enable row level security;
alter table public.project_completion_lines enable row level security;

drop policy if exists "office and ceo can read project_completions" on public.project_completions;
create policy "office and ceo can read project_completions"
  on public.project_completions for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

drop policy if exists "office and ceo can read project_completion_lines" on public.project_completion_lines;
create policy "office and ceo can read project_completion_lines"
  on public.project_completion_lines for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

revoke insert, update, delete, truncate on public.project_completions from authenticated, anon;
revoke insert, update, delete, truncate on public.project_completion_lines from authenticated, anon;

-- =========================================
-- confirm_project_completion: 最終原価を確定する(その時点の 4 つの数字を写す)
--   すでに確定していれば、何も変えずに already_confirmed = true を返す(2 回押しても同じ)
-- 戻り値: { project_id, already_confirmed, final_cost_yen, sale_yen }
-- =========================================
create or replace function public.confirm_project_completion(p_project_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_note    text := btrim(coalesce(p_note, ''));
  v_points  jsonb;
  v_final   numeric;
  v_sale    numeric;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '最終原価を確定する権限がありません' using errcode = '42501';
  end if;
  if char_length(v_note) > 500 then
    raise exception '振り返りのメモは 500 文字までです' using errcode = '22023';
  end if;

  -- 案件の行をロックして、同時に 2 回確定されないようにする
  perform 1 from public.projects p where p.id = p_project_id and p.tenant_id = v_tenant for update;
  if not found then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;

  if exists (select 1 from public.project_completions c where c.project_id = p_project_id) then
    select coalesce(sum(l.final_yen), 0) into v_final from public.project_completion_lines l where l.project_id = p_project_id;
    select c.contract_yen + c.additional_billing_yen into v_sale from public.project_completions c where c.project_id = p_project_id;
    return jsonb_build_object('project_id', p_project_id, 'already_confirmed', true, 'final_cost_yen', v_final, 'sale_yen', v_sale);
  end if;

  v_points := public.project_cost_points(p_project_id, v_tenant);

  insert into public.project_completions
    (project_id, tenant_id, contract_yen, additional_billing_yen, budget_version, labor_estimated_yen, note, confirmed_by)
  values (p_project_id, v_tenant,
          (v_points->>'contract_yen')::numeric, (v_points->>'agreed_billing_yen')::numeric,
          (v_points->>'budget_version')::integer, (v_points->>'labor_estimated_yen')::numeric,
          v_note, auth.uid());

  insert into public.project_completion_lines (project_id, category, tenant_id, estimate_yen, budget_yen, forecast_yen, final_yen)
  select p_project_id, k.category, v_tenant,
         (v_points->'categories'->k.category->>'estimate_yen')::numeric,
         (v_points->'categories'->k.category->>'budget_yen')::numeric,
         f.forecast_yen,
         (v_points->'categories'->k.category->>'actual_yen')::numeric
  from unnest(array['labor', 'subcontract', 'material', 'expense']) as k(category)
  left join public.project_cost_forecasts f on f.project_id = p_project_id and f.category = k.category;

  select coalesce(sum(l.final_yen), 0) into v_final from public.project_completion_lines l where l.project_id = p_project_id;
  v_sale := (v_points->>'contract_yen')::numeric + (v_points->>'agreed_billing_yen')::numeric;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_completion.confirmed', 'project', p_project_id,
          jsonb_build_object('final_cost_yen', v_final, 'sale_yen', v_sale, 'points', v_points, 'note', v_note));

  return jsonb_build_object('project_id', p_project_id, 'already_confirmed', false, 'final_cost_yen', v_final, 'sale_yen', v_sale);
end;
$$;

comment on function public.confirm_project_completion(uuid, text) is
  '最終原価を確定する(見積時・実行予算・施工中の見込み・実績を写して固定)。監査ログも同じトランザクションで';

-- =========================================
-- reopen_project_completion: 確定を取り消す(あとから請求が届いたとき。取り消した数字は監査ログに残る)
--   確定していない案件でも、エラーにしない(2 回押しても同じ)
-- 戻り値: { project_id, reopened }
-- =========================================
create or replace function public.reopen_project_completion(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_lines   jsonb;
  v_head    jsonb;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '確定を取り消す権限がありません' using errcode = '42501';
  end if;

  select jsonb_agg(to_jsonb(l) - 'tenant_id' - 'project_id') into v_lines
  from public.project_completion_lines l where l.project_id = p_project_id and l.tenant_id = v_tenant;

  delete from public.project_completions c
  where c.project_id = p_project_id and c.tenant_id = v_tenant
  returning to_jsonb(c) - 'tenant_id' into v_head;

  if v_head is null then
    return jsonb_build_object('project_id', p_project_id, 'reopened', false);
  end if;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_completion.reopened', 'project', p_project_id,
          jsonb_build_object('completion', v_head, 'lines', v_lines));

  return jsonb_build_object('project_id', p_project_id, 'reopened', true);
end;
$$;

comment on function public.reopen_project_completion(uuid) is
  '最終原価の確定を取り消す。取り消した数字は監査ログに残る';

revoke all on function public.confirm_project_completion(uuid, text) from public, anon;
revoke all on function public.reopen_project_completion(uuid) from public, anon;
grant execute on function public.confirm_project_completion(uuid, text) to authenticated;
grant execute on function public.reopen_project_completion(uuid) to authenticated;
