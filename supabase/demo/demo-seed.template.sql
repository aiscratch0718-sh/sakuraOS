-- =========================================
-- デモ動画用のデータ(本番に流す版)。tools/demo/build-demo-seed.mjs の demo-seed.sql と同じ考え方を、
-- DB の中で組み立てる形にしたもの(SQL の文字数を小さくするため)。
--   - 金額の式は src/features/estimates/calc.ts と同じ: 見積単価 = 原価×(1+率)を 10 円単位に切り上げ /
--     金額 = 単価×数量(四捨五入)/ 現場経費 = 1 日 3,500 円・20% × 工期の日数 / 税 = 10% 切り捨て
--   - 作業員は、クラフトバンクから取り込んだメンバー(id が de000000-0000-4000-800b-)を使う
--   - 入れる行の id はすべて de000000- で始まる。客先・案件の備考に【デモ】。消すときは demo-delete.sql
--   - 基準日と原価表は tools/demo/render-demo-seed.py が埋める(下の b と costs)
-- =========================================
do $$
declare
  b date := '__BASE__';
  t uuid := '00000000-0000-0000-0000-000000000001';
  o uuid := '75439812-0ac8-4f3a-a522-57590403604c';               -- 事務(動画でログインする人)
  staff uuid := 'de000000-0000-4000-800b-000000000003';            -- 見積の担当(営業部)
  managers uuid[];                                                 -- 案件の担当(施工部)
  crew uuid[];                                                     -- 手配する作業員(施工部)
  note text := '【デモ】動画用のデータ(docs/demo/DEMO-PLAN.md)';
  costs text := '__COSTS__';
  -- 客先: 名前|住所
  custs text[] := array['有限会社 長町ハウス|仙台市太白区長町 5丁目','青葉ビルメンテ株式会社|仙台市青葉区中央 2丁目','東和ハウジング株式会社|仙台市泉区南光台',
    '有限会社 みやぎ設備|仙台市若林区荒井','泉リフォーム株式会社|仙台市青葉区一番町','株式会社 仙南工務店|名取市増田','社会福祉法人 杜の子会|仙台市宮城野区福室',
    '株式会社 宮城レジデンス|仙台市青葉区八幡','株式会社 ひより食堂|塩竈市海岸通','東北精機株式会社|岩沼市下野郷','みなと食品株式会社|仙台市宮城野区港','北杜化成株式会社|多賀城市栄'];
  -- 見積: キー|客先番号|工事名|工事場所|発行(日)|着工(日)|完工(日)|材料|人工|見積の状態|案件の状態|契約(日)|支払条件|必要人数
  ests text[] := array[
    'e1|2|中央ビル 3F 給排水改修工事|仙台市青葉区中央 2丁目|-9|10|24|VP-025:14:28,VP-050:10:28,DV-L50:24:30,TS-L20:30:30,HO-25:20:25,GV-25:3:25|配管工:10:25,配管工(手元):6:25|sent|estimate|||',
    'e2|3|佐藤様邸 給湯器交換工事|仙台市泉区南光台|-6|8|8|WH-24:1:22,PEX-13:12:35,BV-20:2:30,HO-20:6:25|配管工:1.5:30|sent|estimate|||',
    'e3|4|若林アパート 排水管更新工事|仙台市若林区荒井|-4|20|34|VU-100:12:28,VP-075:8:28,DV-L100:16:30,DV-Y100:6:30,CO-100:3:30|配管工:12:25,はつり・解体工:4:25|sent|estimate|||',
    'e4|5|カフェ店舗 トイレ改修工事|仙台市青葉区一番町|-15|5|9|TO-01:2:20,WB-01:1:20,VP-050:4:30,DV-L50:10:30|配管工:4:25|sent|estimate|||',
    'e8|6|名取 戸建 新築給排水工事|名取市増田|-35|-10|10|VP-020:24:25,VP-050:12:25,PEX-13:60:30,PEX-16:30:30|配管工:12:20|rejected||||',
    'e5|7|杜の子保育園 給水管更新工事|仙台市宮城野区福室|-50|-30|-14|HI-020:20:30,HI-025:12:30,HI-L20:40:35,BV-20:8:30,HO-20:24:25|配管工:16:25,配管工(手元):10:25|accepted|completed|-42|完成引渡し時に全額|',
    'e6|8|グランメゾン八幡 共用部排水立管更新|仙台市青葉区八幡|-20|6|30|VP-100:16:28,VU-150:6:28,DV-Y100:12:30,DV-L100:20:30,CO-100:6:30|配管工:22:25,配管工(手元):18:25,はつり・解体工:6:25|accepted|active|-5|着手時30%・完成時70%|3',
    'e7|9|ひより食堂 厨房給排水工事|塩竈市海岸通|-80|-60|-48|VP-050:10:30,SGP-20:6:25,BV-20:6:30,GV-25:2:25|配管工:8:25,溶接工:3:25|accepted|completed|-70|完成引渡し時に全額|',
    'e10|10|岩沼工場 給水配管増設工事|岩沼市下野郷|-28|-3|12|SGP-20:14:25,GV-25:4:25,CV-20:3:25,HO-25:30:25,HT-50:8:30|配管工:12:25,溶接工:6:25|accepted|active|-16|着手時30%・完成時70%|3',
    'p1|11|仙台工場 冷却水配管更新工事|仙台市宮城野区港 3丁目|-40|-12|18|SGP-20:60:25,GV-25:10:25,CV-20:6:25,HO-25:80:25,HT-50:20:30|配管工:40:25,溶接工:16:25,配管工(手元):20:25|accepted|active|-25|月末締め 出来高払い|4',
    'p2|12|多賀城工場 プロセス配管工事|多賀城市栄 2丁目|-30|-5|25|SGP-20:40:25,GV-25:12:25,BV-20:10:30,CV-20:8:25,HO-25:50:25|配管工:30:25,溶接工:20:25|accepted|active|-18|着手時50%・完成時50%|3'];
  labor jsonb := '{"配管工":20000,"配管工(手元)":15000,"溶接工":24000,"はつり・解体工":18000}';
  colors text[] := array['blue','green','amber','violet'];
  works text[] := array['配管|冷却水|配管施工','保温|一般保温|施工','配管|冷媒|ステンレス溶接配管'];
  f text[]; x text; y text[]; i int; j int; k int; n int;
  v_est uuid; v_proj uuid; v_item uuid; v_cost record; v_ord int;
  v_sale numeric; v_price numeric; v_amt numeric; v_days int; v_ym text; v_no int;
  n_item int := 0; n_s int := 0; n_a int := 0; n_r int := 0; n_row int := 0;
  monday date; d date; pool uuid[]; need int; short int; sid uuid; rid uuid; lastwd date; ai int; pend boolean; w text[];
  est_rows text[];
begin
  select array_agg(('de000000-0000-4000-800b-' || lpad(g::text, 12, '0'))::uuid order by g) into managers from unnest(array[31, 17, 20, 23]) g;
  select array_agg(('de000000-0000-4000-800b-' || lpad(g::text, 12, '0'))::uuid order by g) into crew
    from generate_series(17, 35) g;                                -- 工事部1〜4課・非破壊検査部・さくら・施工部(無所属)
  crew := crew || (select array_agg(('de000000-0000-4000-800b-' || lpad(g::text, 12, '0'))::uuid order by g) from generate_series(49, 57) g); -- 三和鋼産

  -- 自社情報(会社のサイトの会社概要より)
  insert into public.company_profiles (tenant_id, company_name, representative, postal_code, address, tel, fax, updated_by)
  values (t, 'さくら株式会社', '代表取締役 高橋 和義', '985-0823', '宮城県宮城郡七ヶ浜町遠山1-8-34', '022-781-6880', '022-781-8864', o)
  on conflict (tenant_id) do nothing;

  -- 客先
  for i in 1..array_length(custs, 1) loop
    f := string_to_array(custs[i], '|');
    insert into public.customers (id, tenant_id, name, address, note, is_active)
    values (('de000000-0000-4000-8001-' || lpad(i::text, 12, '0'))::uuid, t, f[1], f[2], note, true);
  end loop;

  -- 原価表(取り込む前の単価。動画で見本の CSV を取り込むと 値上がり・新規 が出る)
  i := 0;
  foreach x in array string_to_array(costs, ';') loop
    i := i + 1; f := string_to_array(x, '|');
    insert into public.cost_items (id, tenant_id, code, name, spec, unit, cost_yen, category, supplier, is_active, created_at, updated_at)
    values (('de000000-0000-4000-8005-' || lpad(i::text, 12, '0'))::uuid, t, f[1], f[2], f[3], f[4], f[5]::numeric, f[6], f[7], true, b - 38, b - 38);
  end loop;

  -- 見積(発行日の古い順に番号を振る。番号は作成月ごとの連番 = next_doc_number と同じ数え方)
  select array_agg(r order by (split_part(r, '|', 5))::int) into est_rows from unnest(ests) r;
  for i in 1..array_length(est_rows, 1) loop
    f := string_to_array(est_rows[i], '|');
    v_est := ('de000000-0000-4000-8003-' || lpad(i::text, 12, '0'))::uuid;
    v_proj := case when f[11] <> '' then ('de000000-0000-4000-8002-' || lpad(i::text, 12, '0'))::uuid end;
    v_ym := to_char(b + f[5]::int, 'YYYYMM');
    select count(*) + 1 into v_no from public.estimates e
      where e.tenant_id = t and to_char(e.created_at at time zone 'Asia/Tokyo', 'YYYYMM') = v_ym;

    if v_proj is not null then
      insert into public.projects (id, tenant_id, customer_id, name, status, contract_amount_cents, started_at, ended_at, site_address, manager_id, estimate_due_date, note, created_at)
      values (v_proj, t, ('de000000-0000-4000-8001-' || lpad(f[2], 12, '0'))::uuid, f[3], f[11], null,
              b + f[6]::int, b + f[7]::int, f[4], managers[1 + (i % 4)],
              case when f[11] = 'estimate' then b + f[5]::int end, note, b + f[5]::int - 3);
    end if;
    insert into public.estimates (id, tenant_id, customer_id, project_id, estimate_no, title, status, issue_date, expiry_date,
                                  created_by, staff_id, site_address, work_start_date, work_end_date, contract_date, payment_terms, created_at)
    values (v_est, t, ('de000000-0000-4000-8001-' || lpad(f[2], 12, '0'))::uuid, v_proj,
            'SKR_M_' || v_ym || '_' || lpad(v_no::text, 4, '0'), f[3], f[10]::public.estimate_status,
            b + f[5]::int, b + f[5]::int + 30, o, staff, f[4], b + f[6]::int, b + f[7]::int,
            case when f[12] <> '' then b + f[12]::int end, nullif(f[13], ''), (b + f[5]::int)::timestamp at time zone 'Asia/Tokyo' + interval '10 hours');
    insert into public.estimate_costs (estimate_id, tenant_id, target_margin_pct) values (v_est, t, 25);

    v_sale := 0; v_ord := 0;
    -- 材料
    foreach x in array string_to_array(f[8], ',') loop
      y := string_to_array(x, ':');
      select c.* into v_cost from public.cost_items c where c.tenant_id = t and c.code = y[1] and c.id::text like 'de000000-%';
      v_price := ceil(v_cost.cost_yen * (100 + y[3]::numeric) / 100 / 10) * 10;
      v_amt := round(v_price * y[2]::numeric);
      n_item := n_item + 1; v_ord := v_ord + 1; v_sale := v_sale + v_amt;
      v_item := ('de000000-0000-4000-8004-' || lpad(n_item::text, 12, '0'))::uuid;
      insert into public.estimate_items (id, estimate_id, display_order, name, spec, kind, quantity, unit, unit_price_cents, amount_cents)
      values (v_item, v_est, v_ord, v_cost.name, v_cost.spec, 'material', y[2]::numeric, v_cost.unit, v_price * 100, v_amt * 100);
      insert into public.estimate_item_costs (item_id, tenant_id, unit_cost_yen, markup_pct, cost_item_id, cost_code)
      values (v_item, t, v_cost.cost_yen, y[3]::numeric, v_cost.id, v_cost.code);
    end loop;
    -- 人工
    foreach x in array string_to_array(f[9], ',') loop
      y := string_to_array(x, ':');
      v_price := ceil((labor ->> y[1])::numeric * (100 + y[3]::numeric) / 100 / 10) * 10;
      v_amt := round(v_price * y[2]::numeric);
      n_item := n_item + 1; v_ord := v_ord + 1; v_sale := v_sale + v_amt;
      v_item := ('de000000-0000-4000-8004-' || lpad(n_item::text, 12, '0'))::uuid;
      insert into public.estimate_items (id, estimate_id, display_order, name, spec, kind, quantity, unit, unit_price_cents, amount_cents)
      values (v_item, v_est, v_ord, y[1], '', 'labor', y[2]::numeric, '人工', v_price * 100, v_amt * 100);
      insert into public.estimate_item_costs (item_id, tenant_id, unit_cost_yen, markup_pct, cost_item_id, cost_code)
      values (v_item, t, (labor ->> y[1])::numeric, y[3]::numeric, null, null);
    end loop;
    -- 現場経費(1 日 3,500 円・20% → 4,200 円 × 工期の日数)
    v_days := (f[7]::int - f[6]::int) + 1;
    n_item := n_item + 1; v_ord := v_ord + 1; v_sale := v_sale + 4200 * v_days;
    v_item := ('de000000-0000-4000-8004-' || lpad(n_item::text, 12, '0'))::uuid;
    insert into public.estimate_items (id, estimate_id, display_order, name, spec, kind, quantity, unit, unit_price_cents, amount_cents)
    values (v_item, v_est, v_ord, '現場経費', '車両・駐車場・消耗品', 'site', v_days, '日', 420000, 4200 * v_days * 100);
    insert into public.estimate_item_costs (item_id, tenant_id, unit_cost_yen, markup_pct, cost_item_id, cost_code)
    values (v_item, t, 3500, 20, null, null);

    update public.estimates
       set subtotal_cents = v_sale * 100, tax_rate = 0.10, tax_cents = floor(v_sale * 0.10) * 100, total_cents = (v_sale + floor(v_sale * 0.10)) * 100
     where id = v_est;
    if v_proj is not null and f[11] <> 'estimate' then
      update public.projects set contract_amount_cents = v_sale * 100 where id = v_proj;
    end if;
  end loop;

  -- 手配表(今週の月〜土 + 来週の月〜水)。工事中の案件に作業員を割り当てる。翌日の多賀城だけ 1 人足りないまま
  monday := b - ((extract(isodow from b)::int) - 1);
  foreach d in array array[monday, monday + 1, monday + 2, monday + 3, monday + 4, monday + 5, monday + 7, monday + 8, monday + 9] loop
    pool := crew; ai := 0;
    for v_proj, f in
      select p.id, string_to_array(r, '|')
        from unnest(est_rows) with ordinality as u(r, ord)
        join public.projects p on p.id = ('de000000-0000-4000-8002-' || lpad(u.ord::text, 12, '0'))::uuid
       where split_part(r, '|', 11) = 'active'
       order by u.ord
    loop
      ai := ai + 1;
      continue when d < b + f[6]::int or d > b + f[7]::int;
      need := coalesce(nullif(f[14], '')::int, 2);
      short := case when f[1] = 'p2' and d = b + 1 then 1 else 0 end;
      n_s := n_s + 1; sid := ('de000000-0000-4000-8006-' || lpad(n_s::text, 12, '0'))::uuid;
      insert into public.schedule_entries (id, tenant_id, project_id, work_date, kind, title, start_time, end_time, required_count, status, color_label, address, created_by)
      values (sid, t, v_proj, d, 'fieldwork', f[3], '08:00', '17:00', need, case when d < b then 'done' else 'confirmed' end, colors[1 + (ai - 1) % 4], f[4], o);
      for k in 1..(need - short) loop
        exit when coalesce(array_length(pool, 1), 0) = 0;
        n_a := n_a + 1;
        insert into public.schedule_assignments (id, tenant_id, entry_id, profile_id, created_by)
        values (('de000000-0000-4000-8007-' || lpad(n_a::text, 12, '0'))::uuid, t, sid, pool[1], o);
        pool := pool[2:];
      end loop;
    end loop;
  end loop;

  -- 日報(先週分は承認済み。前の稼働日の残業 2 件は承認待ち)
  lastwd := case when extract(isodow from b - 1) = 7 then b - 2 else b - 1 end;
  ai := 0;
  for v_proj, f in
    select p.id, string_to_array(r, '|')
      from unnest(est_rows) with ordinality as u(r, ord)
      join public.projects p on p.id = ('de000000-0000-4000-8002-' || lpad(u.ord::text, 12, '0'))::uuid
     where split_part(r, '|', 11) = 'active' and split_part(r, '|', 1) <> 'e6'
     order by u.ord
  loop
    ai := ai + 1;
    for k in -7..-1 loop
      d := b + k;
      continue when extract(isodow from d) = 7 or d < b + f[6]::int;
      pend := d = lastwd and ai <= 2;
      n_r := n_r + 1; rid := ('de000000-0000-4000-8008-' || lpad(n_r::text, 12, '0'))::uuid;
      insert into public.report3_entries (id, tenant_id, user_id, project_id, work_date, submitted_at, requires_leader_approval, approved_at, approved_by)
      values (rid, t, crew[1 + ((ai - 1) * 3 + k + 14) % array_length(crew, 1)], v_proj, d, (d + time '17:30') at time zone 'Asia/Tokyo', pend,
              case when pend then null else ((d + 1) + time '09:00') at time zone 'Asia/Tokyo' end, case when pend then null else o end);
      w := string_to_array(works[1 + (n_r + ai) % 3], '|');
      n_row := n_row + 1;
      insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
      values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, w[1], w[2], w[3], case when pend then 6 else 5 end,
              split_part(f[3], ' ', 1) || case when pend then ' 残業あり' else '' end);
      n_row := n_row + 1;
      insert into public.report3_rows (id, entry_id, l1, l2, l3, hours, memo)
      values (('de000000-0000-4000-8009-' || lpad(n_row::text, 12, '0'))::uuid, rid, '保温', '一般保温', '施工', case when pend then 3.5 else 3 end, null);
    end loop;
  end loop;
end $$;
