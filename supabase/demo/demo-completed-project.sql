-- =========================================
-- デモ用: 完工した案件「杜の子保育園 給水管更新工事」に、見積 → 実行予算 → 施工中の見込み → 実績 → 確定 までを通しで入れる
--   (完工の比較の画面 /pc/projects/[id]/completion に、4 時点の数字を出すため)
--
--   - 実行予算・残りの見込み・追加工事の台帳・最終原価の確定は、画面と同じ DB の関数を通す
--     (事務のテスト用アカウントとして実行する。監査ログにも残る)
--   - 日報(id は de000000-0000-4000-8008- の 13〜40)と仕入の請求(de000000-0000-4000-800b- の 9〜13)は、直接入れる
--   - 仕入先の名前は架空で、【デモ】を付ける
--   - 労務費は、時給が入っていない作業員 3 名の日報 220 時間 = 27.5 人工 × 実行予算の労務単価の平均 18,000 円 = 495,000 円(概算)
--
-- 入る数字(原価合計 / 売上 / 粗利率):
--   見積時          610,740 / 764,580 / 20.1%
--   実行予算        590,740 / 764,580 / 22.7%   (配管工を 16 → 15 人工に見直し)
--   施工中の見込み  641,000 / 824,580 / 22.3%   (11/15 時点。追加工事 60,000 円が合意済み)
--   実績            672,500 / 824,580 / 18.4%   (後半に労務費が増えた・保温を外注にした)
--
-- 何度流しても同じ: すでに実行予算か確定の記録がある案件には、何もしない(全体が 1 トランザクション)
-- 消すとき: demo-delete.sql(日報・仕入は id で、あとは案件と一緒に消える)
-- 注意: 体験版のあとの確認(demo-reset-after-recording.sql のあと)で数える日報の件数は、12 件 → 40 件になる
-- =========================================
do $$
declare
  t          constant uuid := '00000000-0000-0000-0000-000000000001';
  v_project  constant uuid := 'de000000-0000-4000-8002-000000000002';
  v_office   uuid;
  v_crew     uuid[];
  v_budget   uuid;
  v_lines    jsonb;
  d          date;
  n_r        integer := 12;   -- 日報の id の続き
  n_row      integer := 24;   -- 日報の行の id の続き
  rid        uuid;
  i          integer;
begin
  if not exists (select 1 from public.projects p where p.id = v_project and p.tenant_id = t) then
    raise notice 'デモの案件がありません。先に demo-seed を流してください';
    return;
  end if;
  if exists (select 1 from public.project_budgets b where b.project_id = v_project)
     or exists (select 1 from public.project_completions c where c.project_id = v_project) then
    raise notice 'すでに入っています。何もしません';
    return;
  end if;

  -- 事務の人として実行する(関数が、テナントと役割を確かめるため)
  select p.id into v_office
  from public.profiles p
  where p.tenant_id = t and p.role::text = 'office'
  order by (p.id = '75439812-0ac8-4f3a-a522-57590403604c') desc, p.id
  limit 1;
  if v_office is null then
    raise exception '事務のアカウントがありません';
  end if;
  perform set_config('request.jwt.claim.sub', v_office::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_office, 'role', 'authenticated')::text, true);

  -- 時給が入っていない作業員 3 名(労務費は概算になる)
  select array_agg(x.id order by x.id) into v_crew
  from (
    select p.id from public.profiles p
    where p.tenant_id = t and p.role::text = 'worker' and coalesce(p.hourly_rate_cents, 0) = 0
      and p.id <> '55f73ab9-16f2-4dc1-85c8-9faf79138690'   -- 動画でスマホから日報を出す、テスト用の作業員は使わない
    order by p.id limit 3
  ) x;
  if coalesce(array_length(v_crew, 1), 0) < 3 then
    raise exception '時給が入っていない作業員が 3 名いません';
  end if;

  -- ① 実行予算 第 1 版(見積から)→ 配管工を 16 → 15 人工に見直して確定
  v_budget := (public.create_project_budget(v_project)->>'budget_id')::uuid;
  select jsonb_agg(jsonb_build_object(
           'line_key', l.line_key, 'category', l.category, 'name', l.name, 'spec', l.spec, 'unit', l.unit,
           'qty', case when l.name = '配管工' then 15 else l.qty end,
           'unit_cost_yen', l.unit_cost_yen,
           'reason', case when l.name = '配管工' then '【デモ】段取りを見直して 1 人工減らす' else '' end)
         order by l.display_order)
    into v_lines
  from public.project_budget_lines l where l.budget_id = v_budget;
  perform public.save_project_budget(v_budget, v_lines, true);

  -- ② 前半(11/9〜11/14): 作業員 2 名 × 6 日 = 96 時間。材料とリースの請求
  for d in select g::date from generate_series(date '2026-11-09', date '2026-11-14', interval '1 day') g loop
    for i in 1..2 loop
      n_r := n_r + 1; rid := ('de000000-0000-4000-8008-' || lpad(n_r::text, 12, '0'))::uuid;
      insert into public.report3_entries (id, tenant_id, user_id, project_id, work_date, submitted_at, requires_leader_approval, approved_at, approved_by)
      values (rid, t, v_crew[i], v_project, d, (d + time '17:30') at time zone 'Asia/Tokyo', false, ((d + 1) + time '09:00') at time zone 'Asia/Tokyo', v_office);
      n_row := n_row + 1;
      insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
      values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, '配管', '冷却水', '配管施工', 5, '【デモ】給水管の更新');
      n_row := n_row + 1;
      insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
      values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, '保温', '一般保温', '施工', 3, null);
    end loop;
  end loop;

  insert into public.supplier_invoices (id, tenant_id, project_id, invoice_type, supplier_name, invoice_date, invoice_number, amount_yen, note)
  values
    ('de000000-0000-4000-800b-000000000009', t, v_project, 'material', '【デモ】仙台管材',   '2026-11-10', 'DEMO-M-005', 68000, '【デモ】HIVP 管・継手・バルブ'),
    ('de000000-0000-4000-800b-000000000010', t, v_project, 'lease',    '【デモ】東北リース', '2026-11-12', 'DEMO-L-003', 22000, '【デモ】仮設の給水ポンプ');

  -- ③ 追加工事の台帳: 撤去範囲の追加(合意済み)
  perform public.save_project_change_order(v_project, 'de000000-0000-4000-800c-000000000001', jsonb_build_object(
    'kind', 'additional', 'title', '【デモ】既設管の撤去範囲の追加(園庭側)', 'category', 'labor', 'occurred_on', '2026-11-13',
    'cost_yen', 45000, 'billing_yen', 60000, 'agreement_status', 'agreed', 'note', '【デモ】11/13 園長と現場で確認。追加の見積で合意'));

  -- ④ 施工中の見込み(11/15 時点): 発生済み 306,000 + 残り 335,000 = 完成時の予想 641,000
  perform public.save_project_forecast(v_project, jsonb_build_array(
    jsonb_build_object('category', 'labor',       'remaining_yen', 252000, 'note', '【デモ】残り 14 人工の見込み'),
    jsonb_build_object('category', 'subcontract', 'remaining_yen',  35000, 'note', '【デモ】保温を外注にする'),
    jsonb_build_object('category', 'material',    'remaining_yen',  18000, 'note', '【デモ】保温材・消耗品'),
    jsonb_build_object('category', 'expense',     'remaining_yen',  30000, 'note', '【デモ】撤去した管の処分')));
  update public.project_cost_forecasts set updated_at = timestamptz '2026-11-15 17:00+09' where project_id = v_project;

  -- ⑤ 後半(11/16〜11/21): 作業員 2 名 × 6 日 + 3 人目が 3 日と半日 = 124 時間。残りの請求
  for d in select g::date from generate_series(date '2026-11-16', date '2026-11-21', interval '1 day') g loop
    for i in 1..3 loop
      continue when i = 3 and d > date '2026-11-19';
      n_r := n_r + 1; rid := ('de000000-0000-4000-8008-' || lpad(n_r::text, 12, '0'))::uuid;
      insert into public.report3_entries (id, tenant_id, user_id, project_id, work_date, submitted_at, requires_leader_approval, approved_at, approved_by)
      values (rid, t, v_crew[i], v_project, d, (d + time '17:30') at time zone 'Asia/Tokyo', false, ((d + 1) + time '09:00') at time zone 'Asia/Tokyo', v_office);
      n_row := n_row + 1;
      insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
      values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, '配管', '冷却水', '配管施工',
              case when i = 3 and d = date '2026-11-19' then 4 else 5 end,
              case when i = 3 then '【デモ】既設管の撤去の応援' else '【デモ】給水管の更新' end);
      if not (i = 3 and d = date '2026-11-19') then
        n_row := n_row + 1;
        insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
        values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, '保温', '一般保温', '施工', 3, null);
      end if;
    end loop;
  end loop;

  insert into public.supplier_invoices (id, tenant_id, project_id, invoice_type, supplier_name, invoice_date, invoice_number, amount_yen, note)
  values
    ('de000000-0000-4000-800b-000000000011', t, v_project, 'material',      '【デモ】みちのく設備商会', '2026-11-17', 'DEMO-M-006', 21500, '【デモ】保温材・消耗品'),
    ('de000000-0000-4000-800b-000000000012', t, v_project, 'subcontractor', '【デモ】青葉保温工業',     '2026-11-20', 'DEMO-S-003', 38000, '【デモ】保温工事'),
    ('de000000-0000-4000-800b-000000000013', t, v_project, 'misc',          '【デモ】宮城環境サービス', '2026-11-21', 'DEMO-X-001', 28000, '【デモ】撤去した管の処分費');

  -- ⑥ 追加工事の台帳: 保温の仕様変更(請求しない・自社負担)
  perform public.save_project_change_order(v_project, 'de000000-0000-4000-800c-000000000002', jsonb_build_object(
    'kind', 'spec_change', 'title', '【デモ】保温の仕様変更(屋外部分を厚く)', 'category', 'subcontract', 'occurred_on', '2026-11-18',
    'cost_yen', 3000, 'billing_yen', 0, 'agreement_status', 'declined', 'note', '【デモ】少額のため自社負担'));

  -- ⑦ 最終原価を確定(11/27)
  perform public.confirm_project_completion(v_project,
    '【デモ】既設管の撤去に手間がかかり、労務費が予算を 45,000 円超えた。撤去範囲の追加は 60,000 円で合意できた。次の見積では、撤去の人工を多めに見る。保温は外注のほうが早かった。');
  update public.project_completions set confirmed_at = timestamptz '2026-11-27 10:00+09' where project_id = v_project;
end $$;
