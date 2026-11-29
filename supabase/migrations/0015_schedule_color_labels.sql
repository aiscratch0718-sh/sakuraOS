-- =========================================
-- 0015_schedule_color_labels.sql
-- 予定の色ラベル(30 色 + 会社ごとに付け替えられる名前)
--
-- 出典: docs/rebuild/CRAFTBANK-PARITY.md「色ラベルの実画面の確認(2026-11-29、S47)」
--   クラフトバンクの色ラベルは「色(30 色で固定)+ 名前(会社ごとに付け替え可)」の組で、
--   予定ごとに 1 つ選ぶ。部署や区分の名前を付けて、予定の分類として使われている。
--
-- 設計方針:
--   1. 追加のみ。既存の列・データは変更しない。
--      schedule_entries.color_label(0014。6 種類の固定値)は使われていないが、消さずに残す。
--   2. 色そのものは DB に持たない。色は 1〜30 の番号(slot)で表し、番号 → 色の対応はアプリ側に置く
--      (src/features/schedules/color-labels.ts)。DB が持つのは「どの番号か」と「付け替えた名前」だけ。
--   3. schedule_entries.color_slot は null 可。null = ラベル未設定(画面では案件ごとの自動の色で表示)。
--   4. schedule_color_labels には「名前を付け替えた番号」だけ行を持つ。行が無い番号は初期の名前で表示する。
--      そのため初期データの投入は不要で、テナントが増えても何もしなくてよい。
--   5. tenant_id で必ずテナントに閉じる(RLS)。閲覧はテナント全員、書き込みは 現場リーダー / 事務 / 管理者 / system
--      (予定そのものを書ける人と同じ)。
--
-- 適用状況: 2026-11-29 に本番(SakuraOS)へ適用済み(version 20261129023441)
--
-- 既存依存:
--   - public.schedule_entries(0014)/ public.tenants / public.profiles
--   - public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

-- 予定に付ける色ラベルの番号(1〜30。null = 未設定)
alter table public.schedule_entries
  add column color_slot smallint check (color_slot between 1 and 30);

comment on column public.schedule_entries.color_slot is
  '色ラベルの番号(1〜30)。null は未設定。色と初期の名前はアプリ側、付け替えた名前は schedule_color_labels';

-- =========================================
-- schedule_color_labels: 色ラベルの名前(テナントごと。付け替えた番号だけ)
-- =========================================
create table public.schedule_color_labels (
  tenant_id   uuid not null references public.tenants(id),
  slot        smallint not null check (slot between 1 and 30),
  name        text not null check (char_length(btrim(name)) between 1 and 20),
  updated_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, slot)
);

comment on table public.schedule_color_labels is
  '色ラベルの名前(テナントごと)。名前を付け替えた番号だけ行を持つ。行が無い番号は初期の名前';

create trigger schedule_color_labels_updated_at
  before update on public.schedule_color_labels
  for each row execute function public.tg_set_updated_at();

-- =========================================
-- RLS
-- =========================================
alter table public.schedule_color_labels enable row level security;

create policy "tenant members can read schedule_color_labels"
  on public.schedule_color_labels for select
  using (tenant_id = public.user_tenant_id());

create policy "leader/office/ceo can write schedule_color_labels"
  on public.schedule_color_labels for all
  using (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
  )
  with check (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
  );

-- =========================================
-- 元に戻す場合(ロールバック手順。通常は実行しない)
-- =========================================
-- drop table if exists public.schedule_color_labels;
-- alter table public.schedule_entries drop column if exists color_slot;
