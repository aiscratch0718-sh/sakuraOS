// 0018_estimate_costs.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// WASM 版 Postgres(PGlite)をメモリ上で起動し、0001 → 0017 → 0018 を流して、
// 見積の保存(新規・上書き・2 回送信・失敗時の取り消し)と、原価が社内だけに見えることを確認する。
//
// 実行方法(リポジトリ外の作業フォルダで):
//   npm init -y && npm install @electric-sql/pglite@0.2
//   node <このファイル> <リポジトリのパス>
//
// 注意:
//  - auth スキーマは最小限のスタブ。Supabase 本体の auth / PostgREST は再現しない。
//  - estimates / estimate_items / next_doc_number はリポジトリの migration に無い(本番にだけある)ため、
//    本番と同じ列・RLS のスタブをここで作る。
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import fs from "node:fs";

const repo = process.argv[2];
const db = new PGlite({ extensions: { uuid_ossp } });
let failed = 0;
const ok = (label, extra = "") => console.log("OK  ", label, extra);
const ng = (label, extra = "") => { failed += 1; console.log("FAIL", label, extra); };
const run = async (label, sql) => { try { await db.exec(sql); ok(label); } catch (e) { ng(label, "→ " + e.message); } };
const expectFail = async (label, sql) => {
  try { await db.exec(sql); ng(label, "(通ってしまった)"); } catch (e) { ok(label, "→ 拒否: " + e.message.slice(0, 70)); }
};
const check = (label, cond, extra = "") => (cond ? ok(label) : ng(label, extra));

await run("auth stub", `create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
 create role anon nologin; create role authenticated nologin;`);
await run("0001", fs.readFileSync(`${repo}/supabase/migrations/0001_initial.sql`, "utf8"));
await run("本番にだけある表のスタブ(見積)", `
 do $$ begin create type estimate_status as enum ('draft','sent','accepted','rejected','expired'); exception when duplicate_object then null; end $$;
 create table if not exists public.estimates (
   id uuid primary key default uuid_generate_v4(), tenant_id uuid not null references tenants(id),
   customer_id uuid not null references customers(id), project_id uuid references projects(id),
   estimate_no text, title text not null, status estimate_status not null default 'draft',
   issue_date date not null default current_date, expiry_date date,
   subtotal_cents bigint not null default 0, tax_rate numeric not null default 0.10, tax_cents bigint not null default 0, total_cents bigint not null default 0,
   note text, created_by uuid references profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
   stamps jsonb not null default '{}', print_company_stamp boolean not null default true, print_staff_info boolean not null default true, print_company_contact boolean not null default true);
 create table if not exists public.estimate_items (
   id uuid primary key default uuid_generate_v4(), estimate_id uuid not null references estimates(id) on delete cascade,
   display_order integer not null default 0, name text not null, description text, quantity numeric not null default 1, unit text,
   unit_price_cents bigint not null default 0, amount_cents bigint not null default 0, created_at timestamptz not null default now());
 alter table estimates enable row level security; alter table estimate_items enable row level security;
 drop policy if exists "tenant members can read estimates" on estimates;
 create policy "tenant members can read estimates" on estimates for select using (tenant_id = user_tenant_id());
 drop policy if exists "office and ceo can write estimates" on estimates;
 create policy "office and ceo can write estimates" on estimates for all
   using (tenant_id = user_tenant_id() and user_role() in ('office','ceo','system')) with check (tenant_id = user_tenant_id() and user_role() in ('office','ceo','system'));
 drop policy if exists "tenant members can read estimate_items" on estimate_items;
 create policy "tenant members can read estimate_items" on estimate_items for select
   using (exists (select 1 from estimates e where e.id = estimate_id and e.tenant_id = user_tenant_id()));
 drop policy if exists "office and ceo can write estimate_items" on estimate_items;
 create policy "office and ceo can write estimate_items" on estimate_items for all
   using (exists (select 1 from estimates e where e.id = estimate_id and e.tenant_id = user_tenant_id()) and user_role() in ('office','ceo','system'))
   with check (exists (select 1 from estimates e where e.id = estimate_id and e.tenant_id = user_tenant_id()) and user_role() in ('office','ceo','system'));
 create or replace function public.next_doc_number(p_tenant_id uuid, p_doc_type text, p_year_month text) returns text
   language plpgsql security definer set search_path = public as $$
   declare v_count integer; begin
     select count(*) + 1 into v_count from public.estimates where tenant_id = p_tenant_id and to_char(created_at at time zone 'Asia/Tokyo','YYYYMM') = p_year_month;
     return 'SKR_M_' || p_year_month || '_' || lpad(v_count::text, 4, '0'); end; $$;`);

const T1 = "11111111-1111-1111-1111-111111111111", T2 = "22222222-2222-2222-2222-222222222222";
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const C1 = "cccccccc-0000-0000-0000-000000000001", C2 = "cccccccc-0000-0000-0000-000000000002";
const E1 = "eeeeeeee-0000-0000-0000-000000000001", E2 = "eeeeeeee-0000-0000-0000-000000000002", E3 = "eeeeeeee-0000-0000-0000-000000000003";
await run("seed", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),
  ('${U(3)}','${T2}','他社 次郎','office'),('${U(4)}','${T1}','職長 一郎','leader');
 insert into customers(id,tenant_id,name) values ('${C1}','${T1}','長町ハウス'),('${C2}','${T2}','他社の客');`);

await run("0017", fs.readFileSync(`${repo}/supabase/migrations/0017_cost_items.sql`, "utf8"));
const sql0018 = fs.readFileSync(`${repo}/supabase/migrations/0018_estimate_costs.sql`, "utf8");
await run("0018", sql0018);
await run("0018 をもう一度流しても通る", sql0018);
await run("権限", `grant usage on schema public, auth to authenticated; grant all on all tables in schema public, auth to authenticated; grant all on all sequences in schema public to authenticated;`);

let q = await db.query(`select tenant_id, count(*)::int n from labor_rates group by 1 order by 1`);
check("人工の単価の仮の値が、テナントごとに 4 件(2 回流しても増えない)", q.rows.length === 2 && q.rows.every((r) => r.n === 4), JSON.stringify(q.rows));

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role authenticated;`); };
const J = (o) => JSON.stringify(o).replace(/'/g, "''");
const save = async (id, header, items) => (await db.query(`select public.save_estimate('${id}', '${J(header)}'::jsonb, '${J(items)}'::jsonb) as r`)).rows[0].r;

await as(U(1));
await db.exec(`select public.import_cost_items('base.csv', '[{"code":"VP-020","name":"硬質塩ビ管 VP","spec":"20A×4m","unit":"本","cost_yen":980,"category":"配管材","supplier":"仙台管材"}]'::jsonb)`);
const costItem = (await db.query(`select id from cost_items where code='VP-020' and tenant_id='${T1}'`)).rows[0].id;

const header = { customer_id: C1, project_id: "", title: "長町 共同住宅 給排水設備改修工事", issue_date: "2026-11-29", expiry_date: "2026-12-29",
  tax_rate: 0.1, note: "", site_address: "仙台市太白区長町", staff_id: U(1), work_start_date: "2026-12-13", work_end_date: "2026-12-24", target_margin_pct: 25 };
const items = [
  { kind: "material", name: "硬質塩ビ管 VP", spec: "20A×4m", quantity: 18, unit: "本", unit_price_yen: 1280, unit_cost_yen: 980, markup_pct: 30, cost_item_id: costItem, cost_code: "VP-020" },
  { kind: "labor", name: "配管工", spec: "", quantity: 14.5, unit: "人工", unit_price_yen: 25000, unit_cost_yen: 20000, markup_pct: 25, cost_item_id: null, cost_code: null },
  { kind: "site", name: "現場経費", spec: "車両・駐車場・消耗品", quantity: 12, unit: "日", unit_price_yen: 4200, unit_cost_yen: 3500, markup_pct: 20, cost_item_id: null, cost_code: null },
  { kind: "discount", name: "出精値引き", spec: "", quantity: 1, unit: "", unit_price_yen: -5555, unit_cost_yen: null, markup_pct: null, cost_item_id: null, cost_code: null },
];
// 小計 = 18×1280 + 14.5×25000 + 12×4200 − 5555 = 23040 + 362500 + 50400 − 5555 = 430385 / 税 = floor(43038.5) = 43038 / 合計 473423
let r = await save(E1, header, items);
check("新規: 小計・消費税(切り捨て)・合計が合う", r.created === true && r.subtotal_yen === 430385 && r.tax_yen === 43038 && r.total_yen === 473423, JSON.stringify(r));
check("見積番号が自動で付く", /^SKR_M_\d{6}_0001$/.test(r.estimate_no), r.estimate_no);
q = await db.query(`select i.kind, i.display_order, i.amount_cents::float a, c.unit_cost_yen::float uc, c.markup_pct::float mk, c.cost_code
  from estimate_items i left join estimate_item_costs c on c.item_id = i.id where i.estimate_id='${E1}' order by i.display_order`);
check("明細 4 行が順番どおり、金額は 数量 × 単価", q.rows.length === 4 && q.rows.map((x) => x.kind).join() === "material,labor,site,discount" &&
  q.rows[0].a === 2304000 && q.rows[1].a === 36250000 && q.rows[3].a === -555500, JSON.stringify(q.rows));
check("原価の行は、原価がある 3 行だけ(値引きには無い)", q.rows[0].uc === 980 && q.rows[0].mk === 30 && q.rows[0].cost_code === "VP-020" && q.rows[3].uc === null);
q = await db.query(`select e.status, e.site_address, e.staff_id, e.work_start_date::text s, c.target_margin_pct::float t from estimates e join estimate_costs c on c.estimate_id = e.id where e.id='${E1}'`);
check("見積書の追加の列と目標粗利率が入る", q.rows[0].status === "draft" && q.rows[0].site_address === "仙台市太白区長町" && q.rows[0].staff_id === U(1) && q.rows[0].s === "2026-12-13" && q.rows[0].t === 25);

r = await save(E1, header, items);
q = await db.query(`select (select count(*) from estimates)::int e, (select count(*) from estimate_items)::int i, (select count(*) from estimate_item_costs)::int c`);
check("同じ内容を 2 回送っても、見積は 1 件・明細 4 行・原価 3 行のまま", r.created === false && q.rows[0].e === 1 && q.rows[0].i === 4 && q.rows[0].c === 3, JSON.stringify([r, q.rows[0]]));
check("2 回目も見積番号は変わらない", /_0001$/.test(r.estimate_no));

r = await save(E1, { ...header, title: "長町(変更後)", target_margin_pct: 30 }, items.slice(0, 2));
q = await db.query(`select e.title, e.subtotal_cents::float s, (select count(*) from estimate_items where estimate_id=e.id)::int i,
  (select count(*) from estimate_item_costs)::int c, (select target_margin_pct::float from estimate_costs where estimate_id=e.id) t from estimates e where e.id='${E1}'`);
check("上書き: 件名・明細・原価・目標粗利率が入れ替わる(古い原価の行は残らない)", q.rows[0].title === "長町(変更後)" && q.rows[0].s === 38554000 && q.rows[0].i === 2 && q.rows[0].c === 2 && q.rows[0].t === 30, JSON.stringify(q.rows[0]));

r = await save(E1, { ...header, title: "長町(変更後)", target_margin_pct: 30, status: "sent" }, items.slice(0, 2));
q = await db.query(`select status from estimates where id='${E1}'`);
check("状態を渡すと変わる(sent)", q.rows[0].status === "sent");
r = await save(E1, { ...header, title: "長町(変更後)", target_margin_pct: 30 }, items.slice(0, 2));
q = await db.query(`select status from estimates where id='${E1}'`);
check("状態を渡さなければ、そのまま(sent)", q.rows[0].status === "sent");
await expectFail("知らない状態は拒否", `select public.save_estimate('${E1}', '${J({ ...header, status: "won" })}'::jsonb, '${J(items.slice(0, 2))}'::jsonb)`);

r = await save(E2, header, items.slice(0, 1));
check("2 件目の見積番号は 0002", /_0002$/.test(r.estimate_no), r.estimate_no);

const snapshot = async () => (await db.query(`select (select count(*) from estimates)::int e, (select count(*) from estimate_items)::int i, (select count(*) from estimate_item_costs)::int c, (select count(*) from audit_log where action like 'estimate.%')::int a`)).rows[0];
const before = await snapshot();
await expectFail("明細 0 行は拒否", `select public.save_estimate('${E3}', '${J(header)}'::jsonb, '[]'::jsonb)`);
await expectFail("品名が空の行があると全体を取り消す", `select public.save_estimate('${E3}', '${J(header)}'::jsonb, '${J([items[0], { ...items[1], name: " " }])}'::jsonb)`);
await expectFail("値引きが見積金額を超えると拒否", `select public.save_estimate('${E3}', '${J(header)}'::jsonb, '${J([items[0], { ...items[3], unit_price_yen: -999999 }])}'::jsonb)`);
await expectFail("材料の単価がマイナスだと拒否", `select public.save_estimate('${E3}', '${J(header)}'::jsonb, '${J([{ ...items[0], unit_price_yen: -1 }])}'::jsonb)`);
await expectFail("他社のお客様は選べない", `select public.save_estimate('${E3}', '${J({ ...header, customer_id: C2 })}'::jsonb, '${J(items)}'::jsonb)`);
await expectFail("他社のメンバーを担当にできない", `select public.save_estimate('${E3}', '${J({ ...header, staff_id: U(3) })}'::jsonb, '${J(items)}'::jsonb)`);
await expectFail("完工予定が着工予定より前だと拒否", `select public.save_estimate('${E3}', '${J({ ...header, work_start_date: "2026-12-24", work_end_date: "2026-12-13" })}'::jsonb, '${J(items)}'::jsonb)`);
await expectFail("既存の見積の上書きが途中で失敗したら、元の明細が残る", `select public.save_estimate('${E1}', '${J(header)}'::jsonb, '${J([{ ...items[0], name: "" }])}'::jsonb)`);
const after = await snapshot();
check("失敗した保存は、何も増やさず・減らさない", JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));

await as(U(4));
q = await db.query(`select (select count(*) from estimates)::int e, (select count(*) from estimate_items)::int i, (select count(*) from estimate_item_costs)::int c, (select count(*) from estimate_costs)::int t, (select count(*) from labor_rates)::int l`);
check("現場リーダー: 見積書と明細は読めるが、原価・目標粗利率・人工の単価は見えない", q.rows[0].e === 2 && q.rows[0].i === 3 && q.rows[0].c === 0 && q.rows[0].t === 0 && q.rows[0].l === 0, JSON.stringify(q.rows[0]));
await expectFail("現場リーダーは見積を保存できない", `select public.save_estimate('${E3}', '${J(header)}'::jsonb, '${J(items)}'::jsonb)`);
await as(U(2));
await expectFail("作業員は原価の行を直接書けない", `insert into estimate_item_costs(item_id, tenant_id, unit_cost_yen, markup_pct) select id, '${T1}', 1, 1 from estimate_items limit 1`);

await as(U(3));
q = await db.query(`select (select count(*) from estimates)::int e, (select count(*) from estimate_item_costs)::int c, (select count(*) from labor_rates)::int l`);
check("他社の事務: さくらの見積・原価は見えず、人工の単価は自社の 4 件だけ", q.rows[0].e === 0 && q.rows[0].c === 0 && q.rows[0].l === 4, JSON.stringify(q.rows[0]));
await expectFail("他社は、さくらの見積の ID を指定しても上書きできない", `select public.save_estimate('${E1}', '${J({ ...header, customer_id: C2, staff_id: U(3) })}'::jsonb, '${J([{ ...items[1] }])}'::jsonb)`);
await expectFail("他社は、さくらの原価表の材料を明細に使えない", `select public.save_estimate('${E3}', '${J({ ...header, customer_id: C2, staff_id: U(3) })}'::jsonb, '${J([items[0]])}'::jsonb)`);

await as(U(1));
q = await db.query(`select title from estimates where id='${E1}'`);
check("さくらの見積は、他社の操作の影響を受けていない", q.rows[0].title === "長町(変更後)");

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
