-- =========================================
-- 0016_project_fields.sql
-- 案件に、クラフトバンクの案件一覧・案件詳細と同じ項目を足す
--
-- 出典: docs/rebuild/CRAFTBANK-PARITY.md「案件一覧・案件詳細の実画面の確認(2026-11-29、S52)」
-- 畠中様の了承: 2026-11-29(内容を提示のうえ「OKです」)
--
-- 足すもの:
--   manager_id         案件責任者(メンバーへの参照。メンバーが消えたら null に戻す)
--   site_name          現場名
--   site_address       現場住所
--   estimate_due_date  見積期限
--   planned_man_days   想定人工(小数 1 桁、0 以上)
--   status に 'estimate'(見積)を追加
--
-- 設計方針:
--   1. 追加のみ。既存の列・データは変更しない(新しい列はすべて null 可)。
--   2. RLS は変えない(閲覧はテナント全員、書き込みは 事務 / 管理者 / system)。
--   3. 案件責任者が同じテナントのメンバーであることは、保存の処理(Server Action)で確認する。
--   4. 「見積」の案件は、日報の入力と手配表の選択肢には出さない(どちらも status = 'active' だけを読む)。
--   5. 何度流しても同じ結果になるように書く(if not exists / drop constraint if exists)。
--
-- 適用状況: 2026-11-29 に本番(SakuraOS)へ適用済み(名前 project_fields)
-- =========================================

alter table public.projects
  add column if not exists manager_id uuid references public.profiles(id) on delete set null,
  add column if not exists site_name text,
  add column if not exists site_address text,
  add column if not exists estimate_due_date date,
  add column if not exists planned_man_days numeric(8,1);

alter table public.projects drop constraint if exists projects_site_name_length;
alter table public.projects add constraint projects_site_name_length check (char_length(site_name) <= 120);

alter table public.projects drop constraint if exists projects_site_address_length;
alter table public.projects add constraint projects_site_address_length check (char_length(site_address) <= 200);

alter table public.projects drop constraint if exists projects_planned_man_days_range;
alter table public.projects add constraint projects_planned_man_days_range check (planned_man_days >= 0);

alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check
  check (status in ('estimate', 'active', 'completed', 'archived'));

create index if not exists projects_manager_id_idx on public.projects (tenant_id, manager_id);

comment on column public.projects.manager_id is '案件責任者(profiles.id)';
comment on column public.projects.site_name is '現場名';
comment on column public.projects.site_address is '現場住所';
comment on column public.projects.estimate_due_date is '見積期限';
comment on column public.projects.planned_man_days is '想定人工(1 人工 = 8 時間)';
