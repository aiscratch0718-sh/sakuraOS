-- =========================================
-- 0022_project_cost_forecasts.sql
-- 施工中の予実(発生済みの原価 + 残りの見込み = 完成時の予想)
--
-- 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 実績原価の集計・予実管理」
-- 畠中様の了承(2026-12-07): 設計の説明に「進めて」
--   - 発生済みの原価は、日報・仕入の請求・領収書から自動で集める(現場の入力は増やさない)
--   - 残りの見込みは、担当者が費目ごとに入れる
--   - 時給が入っていない人の労務費は、画面の側で「人工 × 実行予算の労務単価の平均」で概算し、概算と明示する
--     (この関数は、時給がある分の金額と、時給が無い分の時間を分けて返す)
--
-- 設計方針:
--   1. 追加のみ。既存の表・列・データは変更しない。
--   2. 残りの見込みは 案件 × 費目 で 1 行(project_cost_forecasts)。
--      表は読み取りだけ許可し、書き込みは関数 save_project_forecast だけが行う。監査ログも同じトランザクション。
--   3. 発生済みの原価は、関数 project_actual_costs が 1 回でまとめて返す(保存はしない。毎回、元のデータから数える)。
--        労務費 = 日報の作業時間 × その人の時給(差し戻された日報は除く)
--        外注費 = 仕入の請求の「協力会社」 / 材料費 = 仕入の請求の「材料」
--        諸経費 = 仕入の請求の「リース」「雑費」 + 領収書(精算が却下されたものは除く)
--   4. 関数は security definer。中で テナント・役割(事務 / 管理者 / system)を必ず確かめる。
--
-- 適用状況: 2026-12-07 に本番(SakuraOS)へ適用済み(名前 project_cost_forecasts)
--
-- 既存依存: public.projects / public.profiles / public.report3_entries / public.report3_rows /
--           public.supplier_invoices / public.receipts / public.tenants / public.audit_log /
--           public.user_tenant_id() / public.user_role()
-- =========================================

create table if not exists public.project_cost_forecasts (
  project_id     uuid not null references public.projects(id) on delete cascade,
  category       text not null check (category in ('labor', 'subcontract', 'material', 'expense')),
  tenant_id      uuid not null references public.tenants(id),
  remaining_yen  numeric(14,0) not null default 0 check (remaining_yen >= 0),
  note           text not null default '' check (char_length(note) <= 200),
  updated_by     uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (project_id, category)
);

comment on table public.project_cost_forecasts is '施工中の「残りの見込み」(案件 × 費目)。社内だけ(事務 / 管理者 / system)';
comment on column public.project_cost_forecasts.category is '費目: labor 労務費 / subcontract 外注費 / material 材料費 / expense 諸経費';
comment on column public.project_cost_forecasts.remaining_yen is 'これから発生する見込みの原価(円)。完成時の予想 = 発生済み + これ';

create index if not exists project_cost_forecasts_tenant_idx on public.project_cost_forecasts (tenant_id);

alter table public.project_cost_forecasts enable row level security;

drop policy if exists "office and ceo can read project_cost_forecasts" on public.project_cost_forecasts;
create policy "office and ceo can read project_cost_forecasts"
  on public.project_cost_forecasts for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

revoke insert, update, delete, truncate on public.project_cost_forecasts from authenticated, anon;

-- =========================================
-- project_actual_costs: 案件の発生済みの原価を、費目ごとにまとめて返す(読むだけ)
-- 戻り値: {
--   labor_rated_yen       時給がある人の労務費(時間 × 時給)
--   labor_rated_hours     その時間
--   labor_unrated_hours   時給が入っていない人の時間(金額は画面の側で概算する)
--   labor_unrated_people  時給が入っていない人の数
--   subcontract_yen / material_yen / expense_supplier_yen(リース・雑費)/ expense_receipt_yen(領収書)
--   supplier_count / receipt_count
-- }
-- =========================================
create or replace function public.project_actual_costs(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_labor   record;
  v_sup     record;
  v_rec     record;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '原価を見る権限がありません' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.tenant_id = v_tenant) then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;

  select coalesce(sum(u.hours * u.rate_cents / 100.0) filter (where u.rate_cents > 0), 0) as rated_yen,
         coalesce(sum(u.hours) filter (where u.rate_cents > 0), 0) as rated_hours,
         coalesce(sum(u.hours) filter (where u.rate_cents is null or u.rate_cents <= 0), 0) as unrated_hours,
         count(*) filter (where (u.rate_cents is null or u.rate_cents <= 0) and u.hours > 0) as unrated_people
    into v_labor
  from (
    select e.user_id, sum(r.hours) as hours, max(pr.hourly_rate_cents) as rate_cents
    from public.report3_entries e
    join public.report3_rows r on r.entry_id = e.id
    left join public.profiles pr on pr.id = e.user_id
    where e.project_id = p_project_id and e.tenant_id = v_tenant and e.rejected_at is null
    group by e.user_id
  ) u;

  select coalesce(sum(s.amount_yen) filter (where s.invoice_type = 'subcontractor'), 0) as subcontract_yen,
         coalesce(sum(s.amount_yen) filter (where s.invoice_type = 'material'), 0) as material_yen,
         coalesce(sum(s.amount_yen) filter (where s.invoice_type in ('lease', 'misc')), 0) as expense_yen,
         count(*) as n
    into v_sup
  from public.supplier_invoices s
  where s.project_id = p_project_id and s.tenant_id = v_tenant;

  select coalesce(sum(c.amount_yen), 0) as yen, count(*) as n
    into v_rec
  from public.receipts c
  where c.project_id = p_project_id and c.tenant_id = v_tenant
    and coalesce(c.reimbursement_status, '') <> 'rejected';

  return jsonb_build_object(
    'labor_rated_yen', round(v_labor.rated_yen),
    'labor_rated_hours', v_labor.rated_hours,
    'labor_unrated_hours', v_labor.unrated_hours,
    'labor_unrated_people', v_labor.unrated_people,
    'subcontract_yen', v_sup.subcontract_yen,
    'material_yen', v_sup.material_yen,
    'expense_supplier_yen', v_sup.expense_yen,
    'expense_receipt_yen', v_rec.yen,
    'supplier_count', v_sup.n,
    'receipt_count', v_rec.n
  );
end;
$$;

comment on function public.project_actual_costs(uuid) is
  '案件の発生済みの原価を費目ごとに返す(日報 × 時給・仕入の請求・領収書)。時給が無い人の時間は金額にせず、時間で返す';

-- =========================================
-- save_project_forecast: 残りの見込みを保存する(費目ごとに上書き。同じ内容を 2 回保存しても結果は同じ)
--   p_rows: [{ category, remaining_yen, note }]
-- 戻り値: { project_id, remaining_total_yen }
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

  insert into public.project_cost_forecasts (project_id, category, tenant_id, remaining_yen, note, updated_by, updated_at)
  select p_project_id, x.category, v_tenant, round(x.remaining_yen), btrim(coalesce(x.note, '')), auth.uid(), now()
  from jsonb_to_recordset(p_rows) as x(category text, remaining_yen numeric, note text)
  on conflict (project_id, category) do update
    set remaining_yen = excluded.remaining_yen, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  select coalesce(sum(f.remaining_yen), 0) into v_total
  from public.project_cost_forecasts f where f.project_id = p_project_id;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_forecast.saved', 'project', p_project_id,
          jsonb_build_object('rows', p_rows, 'remaining_total_yen', v_total));

  return jsonb_build_object('project_id', p_project_id, 'remaining_total_yen', v_total);
end;
$$;

comment on function public.save_project_forecast(uuid, jsonb) is
  '施工中の残りの見込み(費目ごと)を保存する。監査ログも同じトランザクションで';

revoke all on function public.project_actual_costs(uuid) from public, anon;
revoke all on function public.save_project_forecast(uuid, jsonb) from public, anon;
grant execute on function public.project_actual_costs(uuid) to authenticated;
grant execute on function public.save_project_forecast(uuid, jsonb) to authenticated;
