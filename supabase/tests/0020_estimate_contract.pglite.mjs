// 0020_estimate_contract.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// 0001 → 0016 → 0017 → 0018 → 0020 を流して、契約の記録(受注・案件の作成と更新・2 回目・失敗時の取り消し・権限)を確認する。
// 実行方法(リポジトリ外の作業フォルダで):
//   npm init -y && npm install @electric-sql/pglite@0.2
//   node <このファイル> <リポジトリのパス>
// 注意: estimates / estimate_items / next_doc_number は本番にだけあるため、0018 の検証と同じスタブを作る。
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
const M = (n) => fs.readFileSync(`${repo}/supabase/migrations/${n}`, "utf8");

await run("auth stub", `create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
 create role anon nologin; create role authenticated nologin;`);
await run("0001", M("0001_initial.sql"));
await run("projects 実DB列", `alter table projects add column code text, add column started_at date, add column ended_at date, add column note text, add column updated_at timestamptz not null default now();`);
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
const P9 = "aaaaaaaa-0000-0000-0000-000000000009";
await run("seed", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','職長 一郎','leader'),('${U(3)}','${T2}','他社 次郎','office');
 insert into customers(id,tenant_id,name) values ('${C1}','${T1}','長町ハウス'),('${C2}','${T2}','他社の客');`);
await run("0016", M("0016_project_fields.sql"));
await run("0017", M("0017_cost_items.sql"));
await run("0018", M("0018_estimate_costs.sql"));
const sql = M("0020_estimate_contract.sql");
await run("0020", sql);
await run("0020 をもう一度流しても通る", sql);
await run("権限", `grant usage on schema public, auth to authenticated; grant all on all tables in schema public, auth to authenticated; grant all on all sequences in schema public to authenticated;`);
await run("見積のデータ", `
 insert into projects(id,tenant_id,name,status,contract_amount_cents) values ('${P9}','${T1}','見積中の案件','estimate',null);
 insert into estimates(id,tenant_id,customer_id,estimate_no,title,status,issue_date,subtotal_cents,tax_cents,total_cents,site_address,staff_id,work_start_date,work_end_date)
 values ('${E1}','${T1}','${C1}','SKR_M_1','長町 給排水改修工事','sent','2026-12-06',41844000,4184400,46028400,'仙台市太白区長町','${U(1)}','2026-12-13','2026-12-24'),
        ('${E2}','${T1}','${C1}','SKR_M_2','既存の案件の見積','draft','2026-12-06',10000000,1000000,11000000,null,null,'2027-01-10',null),
        ('${E3}','${T2}','${C2}','X_1','他社の見積','draft','2026-12-06',100,10,110,null,null,null,null);
 update estimates set project_id='${P9}' where id='${E2}';`);

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role authenticated;`); };
const rec = async (id, date, terms) => (await db.query(`select public.record_estimate_contract('${id}', ${date === null ? "null" : `'${date}'`}, ${terms === null ? "null" : `'${terms}'`}) as r`)).rows[0].r;

await as(U(1));
let r = await rec(E1, "2026-12-07", " 着手時30%・完成時70% ");
check("案件が無い見積: 案件を作る", r.project_created === true && !!r.project_id, JSON.stringify(r));
let q = await db.query(`select e.status, e.contract_date::text d, e.payment_terms t, e.project_id = '${r.project_id}' linked from estimates e where id='${E1}'`);
check("見積は「受注」・契約日・支払条件(前後の空白なし)・案件に紐づく", q.rows[0].status === "accepted" && q.rows[0].d === "2026-12-07" && q.rows[0].t === "着手時30%・完成時70%" && q.rows[0].linked, JSON.stringify(q.rows[0]));
q = await db.query(`select name, status, customer_id, contract_amount_cents::bigint::text amt, started_at::text s, ended_at::text e, site_address, manager_id from projects where id='${r.project_id}'`);
check("作った案件に、工事名・元請け・税抜金額・工期・現場住所・担当が写る", q.rows[0].name === "長町 給排水改修工事" && q.rows[0].status === "active" && q.rows[0].customer_id === C1 && q.rows[0].amt === "41844000" && q.rows[0].s === "2026-12-13" && q.rows[0].e === "2026-12-24" && q.rows[0].site_address === "仙台市太白区長町" && q.rows[0].manager_id === U(1), JSON.stringify(q.rows[0]));

const firstProject = r.project_id;
r = await rec(E1, "2026-12-08", "完成引渡し時に全額");
q = await db.query(`select count(*)::int n from projects where tenant_id='${T1}'`);
check("2 回目: 案件は増えず、同じ案件を使う", r.project_created === false && r.project_id === firstProject && q.rows[0].n === 2, JSON.stringify([r, q.rows[0]]));
q = await db.query(`select contract_date::text d, payment_terms t from estimates where id='${E1}'`);
check("2 回目: 契約日と支払条件は上書きされる", q.rows[0].d === "2026-12-08" && q.rows[0].t === "完成引渡し時に全額");

r = await rec(E2, "2026-12-07", "月末締め 出来高払い");
q = await db.query(`select status, contract_amount_cents::bigint::text amt, started_at::text s, ended_at e from projects where id='${P9}'`);
check("案件が紐づいた見積: 新しく作らず、その案件の請負金額・工期を合わせ、見積中なら受注・工事中に", r.project_created === false && r.project_id === P9 && q.rows[0].status === "active" && q.rows[0].amt === "10000000" && q.rows[0].s === "2027-01-10" && q.rows[0].e === null, JSON.stringify(q.rows[0]));
q = await db.query(`select count(*)::int n from audit_log where action in ('estimate.contracted','project.created')`);
check("監査ログ: 契約 3 回 + 案件の作成 1 回", q.rows[0].n === 4, String(q.rows[0].n));

const snap = async () => (await db.query(`select (select count(*) from projects)::int p, (select count(*) from audit_log)::int a, (select payment_terms from estimates where id='${E1}') t`)).rows[0];
const before = await snap();
await expectFail("契約日が空は拒否", `select public.record_estimate_contract('${E1}', null, '完成引渡し時に全額')`);
await expectFail("支払条件が空は拒否", `select public.record_estimate_contract('${E1}', '2026-12-09', '  ')`);
await expectFail("支払条件 101 文字は拒否", `select public.record_estimate_contract('${E1}', '2026-12-09', '${"あ".repeat(101)}')`);
await expectFail("無い見積は拒否", `select public.record_estimate_contract('eeeeeeee-0000-0000-0000-0000000000ff', '2026-12-09', '全額')`);
await expectFail("他社の見積は拒否(見えない)", `select public.record_estimate_contract('${E3}', '2026-12-09', '全額')`);
const after = await snap();
check("失敗した記録は、何も変えない", JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));

await as(U(2));
await expectFail("現場リーダーは契約を記録できない", `select public.record_estimate_contract('${E1}', '2026-12-09', '全額')`);

await as(U(3));
r = await rec(E3, "2026-12-09", "全額");
q = await db.query(`select tenant_id from projects where id='${r.project_id}'`);
check("他社は自社の見積で契約でき、案件は他社のテナントに作られる", r.project_created === true && q.rows[0].tenant_id === T2);
await as(U(1));
q = await db.query(`select count(*)::int n from projects`);
check("さくらからは他社の案件は見えない(自社の 2 件だけ)", q.rows[0].n === 2);

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
