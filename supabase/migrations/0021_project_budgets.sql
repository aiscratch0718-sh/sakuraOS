-- =========================================
-- 0021_project_budgets.sql
-- 実行予算(受注した見積の積算を引き継ぎ、見積時と並べて、版として確定する)
--
-- 出典: さくら株式会社様への提案資料「予実原価管理」の「② 受注: 実行予算の策定」
-- 畠中様の了承(2026-12-07): 設計の説明に「進めて」
--   - 受注した見積の積算(材料・人工・現場経費)を引き継ぐ。打ち直さない
--   - 見積時と実行予算を並べ、明細ごとの差額と、変更の理由を残す
--   - 費目は 労務費 / 外注費 / 材料費 / 諸経費 の 4 つ。外注費の行は実行予算の中で足せる
--   - 「実行予算 第 1 版」として確定。確定した版は書き換えない。直すときは次の版を作る
--
-- 設計方針:
--   1. 追加のみ。既存の表・列・データは変更しない。
--   2. 見積時の数量・原価単価は、実行予算の明細に「写し」として持つ
--      (あとで見積や原価表が変わっても、当時の見積と比べられる)。
--   3. 作成・保存・確定は関数で行う。表への直接の書き込みは許さない(RLS は読み取りだけ)。
--      関数は security definer。中で テナント・役割(事務 / 管理者 / system)を必ず確かめる。
--      これで「確定した版は書き換えられない」を DB の側で守る。
--   4. 同じ操作を 2 回しても 2 回分にならない
--      (作成: 作成中の版があればそれを返す / 確定: 確定済みならそのまま成功を返す)。
--   5. 案件 1 件につき、作成中の版は 1 つだけ(部分ユニーク索引)。
--   6. 操作は監査ログに、同じトランザクションで残す。
--
-- 適用状況: 2026-12-07 に本番(SakuraOS)へ適用済み(名前 project_budgets)
--
-- 既存依存: public.projects / public.estimates / public.estimate_items / public.estimate_item_costs /
--           public.profiles / public.tenants / public.audit_log /
--           public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

-- 実行予算の版
create table if not exists public.project_budgets (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id),
  project_id           uuid not null references public.projects(id) on delete cascade,
  estimate_id          uuid references public.estimates(id) on delete set null,
  version              integer not null check (version >= 1),
  status               text not null default 'draft' check (status in ('draft', 'confirmed')),
  contract_amount_yen  numeric(14,0) not null check (contract_amount_yen >= 0),
  confirmed_at         timestamptz,
  confirmed_by         uuid references public.profiles(id) on delete set null,
  created_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (project_id, version),
  check ((status = 'confirmed') = (confirmed_at is not null))
);

comment on table public.project_budgets is '実行予算の版(案件ごとに 第 1 版・第 2 版…)。社内だけ(事務 / 管理者 / system)';
comment on column public.project_budgets.estimate_id is '元にした見積(受注した見積)';
comment on column public.project_budgets.status is 'draft 作成中 / confirmed 確定(確定した版は書き換えない)';
comment on column public.project_budgets.contract_amount_yen is '受注金額(税抜・円)の写し。版を作った時点の案件の請負金額';

create unique index if not exists project_budgets_one_draft_idx
  on public.project_budgets (project_id) where status = 'draft';
create index if not exists project_budgets_tenant_project_idx
  on public.project_budgets (tenant_id, project_id);

drop trigger if exists project_budgets_updated_at on public.project_budgets;
create trigger project_budgets_updated_at
  before update on public.project_budgets
  for each row execute function public.tg_set_updated_at();

-- 実行予算の明細
create table if not exists public.project_budget_lines (
  id                      uuid primary key default gen_random_uuid(),
  budget_id               uuid not null references public.project_budgets(id) on delete cascade,
  tenant_id               uuid not null references public.tenants(id),
  line_key                uuid not null default gen_random_uuid(),
  category                text not null check (category in ('labor', 'subcontract', 'material', 'expense')),
  name                    text not null check (char_length(btrim(name)) between 1 and 120),
  spec                    text not null default '' check (char_length(spec) <= 120),
  unit                    text not null default '' check (char_length(unit) <= 20),
  estimate_qty            numeric(12,2) check (estimate_qty >= 0),
  estimate_unit_cost_yen  numeric(12,2) check (estimate_unit_cost_yen >= 0),
  qty                     numeric(12,2) not null check (qty >= 0),
  unit_cost_yen           numeric(12,2) not null check (unit_cost_yen >= 0),
  reason                  text not null default '' check (char_length(reason) <= 200),
  display_order           integer not null default 0,
  created_at              timestamptz not null default now(),
  unique (budget_id, line_key),
  check ((estimate_qty is null) = (estimate_unit_cost_yen is null))
);

comment on table public.project_budget_lines is '実行予算の明細。社内だけ(事務 / 管理者 / system)';
comment on column public.project_budget_lines.line_key is '版をまたいで同じ行を見分けるキー(次の版に写すとき引き継ぐ)';
comment on column public.project_budget_lines.category is '費目: labor 労務費 / subcontract 外注費 / material 材料費 / expense 諸経費';
comment on column public.project_budget_lines.estimate_qty is '見積時の数量(写し)。実行予算で足した行は null';
comment on column public.project_budget_lines.estimate_unit_cost_yen is '見積時の原価単価(写し)。実行予算で足した行は null';
comment on column public.project_budget_lines.reason is '見積時から変えた理由(人工の見直し・仕入単価の改定 など)';

create index if not exists project_budget_lines_budget_idx on public.project_budget_lines (budget_id, display_order);
create index if not exists project_budget_lines_tenant_idx on public.project_budget_lines (tenant_id);

-- RLS: 読み取りだけ(事務 / 管理者 / system)。書き込みは下の関数だけが行う
alter table public.project_budgets enable row level security;
alter table public.project_budget_lines enable row level security;

drop policy if exists "office and ceo can read project_budgets" on public.project_budgets;
create policy "office and ceo can read project_budgets"
  on public.project_budgets for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

drop policy if exists "office and ceo can read project_budget_lines" on public.project_budget_lines;
create policy "office and ceo can read project_budget_lines"
  on public.project_budget_lines for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

revoke insert, update, delete, truncate on public.project_budgets from authenticated, anon;
revoke insert, update, delete, truncate on public.project_budget_lines from authenticated, anon;

-- =========================================
-- create_project_budget: 実行予算の版を作る
--   - 作成中の版があれば、それを返す(2 回押しても 1 つ)
--   - 確定した版があれば、最新の版を写して次の版を作る
--   - 版が無ければ、受注した見積の積算から 第 1 版を作る
--     (材料 → 材料費 / 人工 → 労務費 / 現場経費 → 諸経費。原価の記録がある明細だけを引き継ぐ)
-- 戻り値: { budget_id, version, created }
-- =========================================
create or replace function public.create_project_budget(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant   uuid := public.user_tenant_id();
  v_role     text := public.user_role()::text;
  v_project  record;
  v_budget   uuid;
  v_version  integer;
  v_prev     record;
  v_est      record;
  v_est_id   uuid;
  v_amount   numeric;
  v_lines    integer;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '実行予算を作る権限がありません' using errcode = '42501';
  end if;

  -- 案件の行をロックして、同時に 2 つ作られないようにする
  select p.id, p.contract_amount_cents into v_project
  from public.projects p
  where p.id = p_project_id and p.tenant_id = v_tenant
  for update;
  if v_project.id is null then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;

  select b.id, b.version into v_budget, v_version
  from public.project_budgets b
  where b.project_id = p_project_id and b.tenant_id = v_tenant and b.status = 'draft';
  if v_budget is not null then
    return jsonb_build_object('budget_id', v_budget, 'version', v_version, 'created', false);
  end if;

  select b.id, b.version, b.estimate_id into v_prev
  from public.project_budgets b
  where b.project_id = p_project_id and b.tenant_id = v_tenant and b.status = 'confirmed'
  order by b.version desc
  limit 1;

  if v_prev.id is not null then
    -- 次の版: 最新の確定版を写す(見積時の写し・行のキーも引き継ぐ)
    v_version := v_prev.version + 1;
    v_amount := coalesce(round(v_project.contract_amount_cents / 100.0), 0);
    insert into public.project_budgets (tenant_id, project_id, estimate_id, version, contract_amount_yen, created_by)
    values (v_tenant, p_project_id, v_prev.estimate_id, v_version, v_amount, auth.uid())
    returning id into v_budget;

    insert into public.project_budget_lines
      (budget_id, tenant_id, line_key, category, name, spec, unit, estimate_qty, estimate_unit_cost_yen, qty, unit_cost_yen, reason, display_order)
    select v_budget, v_tenant, l.line_key, l.category, l.name, l.spec, l.unit, l.estimate_qty, l.estimate_unit_cost_yen,
           l.qty, l.unit_cost_yen, l.reason, l.display_order
    from public.project_budget_lines l
    where l.budget_id = v_prev.id;
  else
    -- 第 1 版: 受注した見積から
    select e.id, e.subtotal_cents into v_est
    from public.estimates e
    where e.project_id = p_project_id and e.tenant_id = v_tenant and e.status = 'accepted'
    order by e.contract_date desc nulls last, e.updated_at desc
    limit 1;
    if v_est.id is null then
      raise exception 'この案件には、受注した見積がありません。先に見積の契約を記録してください' using errcode = '22023';
    end if;

    v_version := 1;
    v_est_id := v_est.id;
    v_amount := coalesce(round(coalesce(v_project.contract_amount_cents, v_est.subtotal_cents) / 100.0), 0);
    insert into public.project_budgets (tenant_id, project_id, estimate_id, version, contract_amount_yen, created_by)
    values (v_tenant, p_project_id, v_est.id, v_version, v_amount, auth.uid())
    returning id into v_budget;

    insert into public.project_budget_lines
      (budget_id, tenant_id, category, name, spec, unit, estimate_qty, estimate_unit_cost_yen, qty, unit_cost_yen, display_order)
    select v_budget, v_tenant,
           case i.kind when 'labor' then 'labor' when 'material' then 'material' else 'expense' end,
           left(i.name, 120), left(coalesce(i.spec, ''), 120), left(coalesce(i.unit, ''), 20),
           i.quantity, c.unit_cost_yen, i.quantity, c.unit_cost_yen, i.display_order
    from public.estimate_items i
    join public.estimate_item_costs c on c.item_id = i.id
    where i.estimate_id = v_est.id and i.kind in ('material', 'labor', 'site') and i.quantity >= 0;
  end if;

  get diagnostics v_lines = row_count;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_budget.created', 'project_budget', v_budget,
          jsonb_build_object('project_id', p_project_id, 'version', v_version, 'lines', v_lines,
                             'from_estimate', v_est_id,
                             'from_version', v_prev.version));

  return jsonb_build_object('budget_id', v_budget, 'version', v_version, 'created', true);
end;
$$;

comment on function public.create_project_budget(uuid) is
  '実行予算の版を作る。作成中の版があればそれを返す。確定版があれば写して次の版、無ければ受注した見積から 第 1 版';

-- =========================================
-- save_project_budget: 実行予算の明細を保存する。p_confirm が true なら、その版を確定する
--   p_lines: [{ line_key, category, name, spec, unit, qty, unit_cost_yen, reason }]
--   - 見積から引き継いだ行: 数量・原価単価・理由だけを変えられる(消せない。やめる行は数量を 0 にする)
--   - 実行予算で足した行: 追加・変更・削除ができる
--   - 確定済みの版: p_confirm が true ならそのまま成功(2 回押しても同じ)、false なら変更できない
-- 戻り値: { budget_id, version, status, already_confirmed }
-- =========================================
create or replace function public.save_project_budget(p_budget_id uuid, p_lines jsonb, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_budget  record;
  v_count   integer;
  v_total   numeric;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '実行予算を保存する権限がありません' using errcode = '42501';
  end if;

  select b.id, b.project_id, b.version, b.status into v_budget
  from public.project_budgets b
  where b.id = p_budget_id and b.tenant_id = v_tenant
  for update;
  if v_budget.id is null then
    raise exception '実行予算が見つかりません' using errcode = '23503';
  end if;

  if v_budget.status = 'confirmed' then
    if coalesce(p_confirm, false) then
      return jsonb_build_object('budget_id', v_budget.id, 'version', v_budget.version, 'status', 'confirmed', 'already_confirmed', true);
    end if;
    raise exception '確定した版は変更できません。次の版を作ってください' using errcode = '22023';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception '明細の形が正しくありません' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_lines);
  if v_count > 300 then
    raise exception '明細は 300 行までです' using errcode = '22023';
  end if;

  drop table if exists pg_temp._budget_in;
  create temporary table _budget_in on commit drop as
  select (x.line_key)::uuid as line_key,
         x.category, btrim(coalesce(x.name, '')) as name, btrim(coalesce(x.spec, '')) as spec, btrim(coalesce(x.unit, '')) as unit,
         x.qty, x.unit_cost_yen, btrim(coalesce(x.reason, '')) as reason, t.ord::integer as ord
  from jsonb_array_elements(p_lines) with ordinality as t(elem, ord)
  cross join lateral jsonb_to_record(t.elem) as x(line_key text, category text, name text, spec text, unit text, qty numeric, unit_cost_yen numeric, reason text);

  if exists (select 1 from _budget_in where line_key is null or qty is null or unit_cost_yen is null
                or qty < 0 or qty > 1000000 or unit_cost_yen < 0 or unit_cost_yen > 9999999999
                or char_length(reason) > 200) then
    raise exception '明細に、正しくない数字か長すぎる理由があります' using errcode = '22023';
  end if;
  if (select count(distinct line_key) from _budget_in) <> v_count then
    raise exception '同じ行が 2 回送られています' using errcode = '22023';
  end if;

  -- 見積から引き継いだ行は、消せない(全部そろって届いていること)
  if exists (
    select 1 from public.project_budget_lines l
    where l.budget_id = p_budget_id and l.estimate_qty is not null
      and not exists (select 1 from _budget_in n where n.line_key = l.line_key)
  ) then
    raise exception '見積から引き継いだ行が足りません。画面を読み込み直してください' using errcode = '22023';
  end if;

  -- 実行予算で足した行のうち、届かなかったものは消す
  delete from public.project_budget_lines l
  where l.budget_id = p_budget_id and l.estimate_qty is null
    and not exists (select 1 from _budget_in n where n.line_key = l.line_key);

  -- 見積から引き継いだ行: 数量・原価単価・理由だけ
  update public.project_budget_lines l
  set qty = n.qty, unit_cost_yen = n.unit_cost_yen, reason = n.reason
  from _budget_in n
  where l.budget_id = p_budget_id and l.line_key = n.line_key and l.estimate_qty is not null;

  -- 実行予算で足した行(すでにあるもの): 中身も変えられる
  if exists (
    select 1 from _budget_in n
    where not exists (select 1 from public.project_budget_lines l
                      where l.budget_id = p_budget_id and l.line_key = n.line_key and l.estimate_qty is not null)
      and (n.category is null or n.category not in ('labor', 'subcontract', 'material', 'expense')
           or char_length(n.name) not between 1 and 120 or char_length(n.spec) > 120 or char_length(n.unit) > 20)
  ) then
    raise exception '足した行に、費目か項目名が入っていないものがあります' using errcode = '22023';
  end if;

  update public.project_budget_lines l
  set category = n.category, name = n.name, spec = n.spec, unit = n.unit,
      qty = n.qty, unit_cost_yen = n.unit_cost_yen, reason = n.reason, display_order = 1000 + n.ord
  from _budget_in n
  where l.budget_id = p_budget_id and l.line_key = n.line_key and l.estimate_qty is null;

  -- 新しく足した行
  insert into public.project_budget_lines
    (budget_id, tenant_id, line_key, category, name, spec, unit, qty, unit_cost_yen, reason, display_order)
  select p_budget_id, v_tenant, n.line_key, n.category, n.name, n.spec, n.unit, n.qty, n.unit_cost_yen, n.reason, 1000 + n.ord
  from _budget_in n
  where not exists (select 1 from public.project_budget_lines l where l.budget_id = p_budget_id and l.line_key = n.line_key);

  select coalesce(sum(round(l.qty * l.unit_cost_yen)), 0), count(*) into v_total, v_count
  from public.project_budget_lines l where l.budget_id = p_budget_id;

  if coalesce(p_confirm, false) then
    if v_count = 0 then
      raise exception '明細が 1 行も無いので、確定できません' using errcode = '22023';
    end if;
    update public.project_budgets
    set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid()
    where id = p_budget_id;
  else
    update public.project_budgets set updated_at = now() where id = p_budget_id;
  end if;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(),
          case when coalesce(p_confirm, false) then 'project_budget.confirmed' else 'project_budget.saved' end,
          'project_budget', p_budget_id,
          jsonb_build_object('project_id', v_budget.project_id, 'version', v_budget.version, 'lines', v_count, 'budget_cost_yen', v_total));

  return jsonb_build_object('budget_id', p_budget_id, 'version', v_budget.version,
                            'status', case when coalesce(p_confirm, false) then 'confirmed' else 'draft' end,
                            'already_confirmed', false);
end;
$$;

comment on function public.save_project_budget(uuid, jsonb, boolean) is
  '実行予算の明細を保存する。p_confirm が true なら版を確定する(確定した版は書き換えない)。監査ログも同じトランザクションで';

revoke all on function public.create_project_budget(uuid) from public, anon;
revoke all on function public.save_project_budget(uuid, jsonb, boolean) from public, anon;
grant execute on function public.create_project_budget(uuid) to authenticated;
grant execute on function public.save_project_budget(uuid, jsonb, boolean) to authenticated;
