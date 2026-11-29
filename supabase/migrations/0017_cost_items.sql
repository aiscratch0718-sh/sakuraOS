-- =========================================
-- 0017_cost_items.sql
-- 原価表(仕入先から届く原価表 CSV を取り込み、見積の材料選びに使う)
--
-- 出典: お客様のデモ「SAKURA OS 見積・入金デモ」(2026-11-29 に畠中様から受領)の「1. 原価表取込」
--   列: 品番・品名・規格・単位・仕入単価・分類・仕入先(デモに「列構成は推測」とあり、実物の CSV が届いたら合わせる)
--
-- 設計方針:
--   1. 追加のみ。既存の表・データは変更しない(単価マスタ price_items にも手を入れない)。
--   2. 品番(code)でテナントごとに一意。CSV を取り込むたびに、品番が同じ行は上書き、無い行は追加する。
--      CSV に無い材料は消さない(仕入先ごとに別の CSV が届くため)。
--   3. 取り込みは関数 import_cost_items で行う。材料の更新と、取り込みの記録(cost_item_imports)を
--      1 つのトランザクションで行い、途中で失敗したら全部取り消す。
--      同じ CSV を 2 回取り込んでも材料は変わらない(記録だけ 1 行増える)。
--   4. 単価が変わったときは、前の単価(previous_cost_yen)と変わった時刻(cost_changed_at)を残す。
--      画面の「改定 +5.2%」の表示と、作成済みの見積に「最新原価に更新」を出す判定に使う。
--   5. 仕入単価は社外秘。閲覧・書き込みとも 事務 / 管理者 / system だけ(RLS)。
--      関数は security invoker なので、RLS がそのまま効く。
--   6. tenant_id は関数の中で public.user_tenant_id() から決める(呼び出し側から受け取らない)。
--
-- 適用状況: 2026-11-29 に本番(SakuraOS)へ適用済み(名前 cost_items)
--
-- 既存依存: public.tenants / public.profiles / public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

-- =========================================
-- cost_items: 原価表(材料 1 品目 = 1 行)
-- =========================================
create table public.cost_items (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id),
  code               text not null check (char_length(btrim(code)) between 1 and 80),
  name               text not null check (char_length(btrim(name)) between 1 and 120),
  spec               text not null default '' check (char_length(spec) <= 120),
  unit               text not null default '式' check (char_length(unit) between 1 and 20),
  cost_yen           numeric(12,2) not null check (cost_yen > 0),
  category           text not null default '雑材' check (char_length(category) between 1 and 40),
  supplier           text not null default '' check (char_length(supplier) <= 80),
  previous_cost_yen  numeric(12,2),
  cost_changed_at    timestamptz,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, code)
);

comment on table public.cost_items is '原価表。仕入先の CSV から取り込む材料の仕入単価。見積の材料選びに使う';
comment on column public.cost_items.code is '品番。テナントの中で一意。CSV に品番が無い行は「品名 + 規格」を入れる';
comment on column public.cost_items.cost_yen is '仕入単価(円・税抜)';
comment on column public.cost_items.previous_cost_yen is '直前の仕入単価。単価が変わったことが無ければ null';
comment on column public.cost_items.cost_changed_at is '仕入単価が最後に変わった時刻。変わったことが無ければ null';

create index cost_items_tenant_category_idx on public.cost_items (tenant_id, category, name);

create trigger cost_items_updated_at
  before update on public.cost_items
  for each row execute function public.tg_set_updated_at();

-- =========================================
-- cost_item_imports: 取り込みの記録(1 回の取り込み = 1 行)
-- =========================================
create table public.cost_item_imports (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id),
  file_name      text not null check (char_length(file_name) between 1 and 200),
  row_count      integer not null check (row_count >= 0),
  new_count      integer not null check (new_count >= 0),
  changed_count  integer not null check (changed_count >= 0),
  imported_by    uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);

comment on table public.cost_item_imports is '原価表の取り込みの記録。いつ・誰が・どのファイルを取り込み、何件が新規・改定だったか';

create index cost_item_imports_tenant_created_idx on public.cost_item_imports (tenant_id, created_at desc);

-- =========================================
-- RLS(閲覧・書き込みとも 事務 / 管理者 / system だけ)
-- =========================================
alter table public.cost_items enable row level security;
alter table public.cost_item_imports enable row level security;

create policy "office and ceo can read cost_items"
  on public.cost_items for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

create policy "office and ceo can write cost_items"
  on public.cost_items for all
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'))
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

create policy "office and ceo can read cost_item_imports"
  on public.cost_item_imports for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

create policy "office and ceo can insert cost_item_imports"
  on public.cost_item_imports for insert
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

-- =========================================
-- import_cost_items: CSV 1 つぶんの取り込み(材料の更新 + 記録を 1 トランザクションで)
--
-- p_rows: [{ "code": "...", "name": "...", "spec": "...", "unit": "...", "cost_yen": 980, "category": "...", "supplier": "..." }, ...]
-- 戻り値: { "import_id": uuid, "row_count": n, "new_count": n, "changed_count": n }
-- =========================================
create or replace function public.import_cost_items(p_file_name text, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant   uuid := public.user_tenant_id();
  v_role     text := public.user_role()::text;
  v_now      timestamptz := now();
  v_total    integer;
  v_distinct integer;
  v_new      integer;
  v_changed  integer;
  v_import   uuid;
  v_rows     jsonb;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '原価表を取り込む権限がありません' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception '取り込むデータの形が正しくありません' using errcode = '22023';
  end if;

  -- 一時テーブルは使わない(権限に左右されるため)。正規化した行は、配列の変数に持つ
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', btrim(r.code),
           'name', btrim(r.name),
           'spec', coalesce(btrim(r.spec), ''),
           'unit', coalesce(nullif(btrim(r.unit), ''), '式'),
           'cost_yen', r.cost_yen,
           'category', coalesce(nullif(btrim(r.category), ''), '雑材'),
           'supplier', coalesce(btrim(r.supplier), ''))), '[]'::jsonb),
         count(*), count(distinct btrim(r.code))
    into v_rows, v_total, v_distinct
  from jsonb_to_recordset(p_rows) as r(code text, name text, spec text, unit text, cost_yen numeric, category text, supplier text);

  if v_total = 0 then
    raise exception '取り込む行がありません' using errcode = '22023';
  end if;
  if v_total > 5000 then
    raise exception '一度に取り込めるのは 5000 行までです' using errcode = '22023';
  end if;
  if v_total <> v_distinct then
    raise exception '同じ品番の行が 2 つ以上あります(または品番が空の行があります)' using errcode = '22023';
  end if;

  select count(*) filter (where c.id is null), count(*) filter (where c.id is not null and c.cost_yen <> t.cost_yen)
    into v_new, v_changed
  from jsonb_to_recordset(v_rows) as t(code text, cost_yen numeric)
  left join public.cost_items c on c.tenant_id = v_tenant and c.code = t.code;

  insert into public.cost_items as c (tenant_id, code, name, spec, unit, cost_yen, category, supplier, created_at, updated_at)
  select v_tenant, t.code, t.name, t.spec, t.unit, t.cost_yen, t.category, t.supplier, v_now, v_now
  from jsonb_to_recordset(v_rows) as t(code text, name text, spec text, unit text, cost_yen numeric, category text, supplier text)
  on conflict (tenant_id, code) do update set
    name = excluded.name,
    spec = excluded.spec,
    unit = excluded.unit,
    category = excluded.category,
    supplier = excluded.supplier,
    is_active = true,
    previous_cost_yen = case when c.cost_yen <> excluded.cost_yen then c.cost_yen else c.previous_cost_yen end,
    cost_changed_at = case when c.cost_yen <> excluded.cost_yen then v_now else c.cost_changed_at end,
    cost_yen = excluded.cost_yen;

  insert into public.cost_item_imports (tenant_id, file_name, row_count, new_count, changed_count, imported_by, created_at)
  values (v_tenant, left(btrim(p_file_name), 200), v_total, v_new, v_changed, auth.uid(), v_now)
  returning id into v_import;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'cost_items.imported', 'cost_item_import', v_import,
          jsonb_build_object('file_name', left(btrim(p_file_name), 200), 'row_count', v_total, 'new_count', v_new, 'changed_count', v_changed));

  return jsonb_build_object('import_id', v_import, 'row_count', v_total, 'new_count', v_new, 'changed_count', v_changed);
end;
$$;

comment on function public.import_cost_items(text, jsonb) is
  '原価表 CSV 1 つぶんを取り込む。品番が同じ行は上書き、無い行は追加。材料の更新・取り込みの記録・監査ログを 1 トランザクションで行う';

revoke all on function public.import_cost_items(text, jsonb) from public, anon;
grant execute on function public.import_cost_items(text, jsonb) to authenticated;
