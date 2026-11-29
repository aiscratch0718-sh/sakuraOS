// 0017_cost_items.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// WASM 版 Postgres(PGlite)をメモリ上で起動し、0001 → 0017 を流して、
// 原価表の取り込み(新規・改定・2 回目・失敗時の取り消し)と RLS を確認する。
//
// 実行方法(リポジトリ外の作業フォルダで):
//   npm init -y && npm install @electric-sql/pglite@0.2
//   node <このファイル> <リポジトリのパス>
//
// 注意: auth スキーマは最小限のスタブ。Supabase 本体の auth / PostgREST は再現しない。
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
  try { await db.exec(sql); ng(label, "(通ってしまった)"); } catch (e) { ok(label, "→ 拒否: " + e.message.slice(0, 80)); }
};
const check = (label, cond, extra = "") => (cond ? ok(label) : ng(label, extra));

await run("auth stub", `create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
 create role anon nologin; create role authenticated nologin;`);
await run("0001", fs.readFileSync(`${repo}/supabase/migrations/0001_initial.sql`, "utf8"));

const T1 = "11111111-1111-1111-1111-111111111111", T2 = "22222222-2222-2222-2222-222222222222";
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
await run("seed", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),
  ('${U(3)}','${T2}','他社 次郎','office'),('${U(4)}','${T1}','職長 一郎','leader');`);

await run("0017", fs.readFileSync(`${repo}/supabase/migrations/0017_cost_items.sql`, "utf8"));
await run("権限", `grant usage on schema public, auth to authenticated; grant all on all tables in schema public, auth to authenticated; grant all on all sequences in schema public to authenticated;`);

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role authenticated;`); };
const rows = (list) => JSON.stringify(list.map(([code, name, spec, unit, cost_yen, category, supplier]) => ({ code, name, spec, unit, cost_yen, category, supplier }))).replace(/'/g, "''");
const imp = async (file, list) => (await db.query(`select public.import_cost_items('${file}', '${rows(list)}'::jsonb) as r`)).rows[0].r;

const BASE = [
  ["VP-020", "硬質塩ビ管 VP", "20A×4m", "本", 980, "配管材", "仙台管材"],
  ["VP-050", "硬質塩ビ管 VP", "50A×4m", "本", 2780, "配管材", "仙台管材"],
  ["BD-01", "塩ビ用接着剤", "1kg", "缶", 1450, "雑材", "仙台管材"],
];

await as(U(1));
let r = await imp("base.csv", BASE);
check("1 回目: 3 行すべて新規", r.row_count === 3 && r.new_count === 3 && r.changed_count === 0, JSON.stringify(r));

r = await imp("base.csv", BASE);
check("同じ CSV を 2 回目: 新規 0・改定 0", r.new_count === 0 && r.changed_count === 0, JSON.stringify(r));
let q = await db.query(`select count(*)::int n, count(previous_cost_yen)::int p from cost_items`);
check("材料は 3 行のまま、前の単価は付かない", q.rows[0].n === 3 && q.rows[0].p === 0);

r = await imp("rev.csv", [
  ["VP-050", "硬質塩ビ管 VP", "50A×4m", "本", 2950, "配管材", "仙台管材"],
  ["PEX-20", "架橋ポリエチレン管 被覆付", "20A", "m", 450.5, "配管材", "みちのく設備商会"],
  ["NOUNIT", "単位と分類が空の材料", "", "", 100, "", ""],
]);
check("改定版: 新規 2・改定 1", r.row_count === 3 && r.new_count === 2 && r.changed_count === 1, JSON.stringify(r));
q = await db.query(`select code, cost_yen::float c, previous_cost_yen::float p, cost_changed_at is not null ch, unit, category from cost_items order by code`);
const by = Object.fromEntries(q.rows.map((x) => [x.code, x]));
check("改定した材料に、前の単価と変わった時刻が残る", by["VP-050"].c === 2950 && by["VP-050"].p === 2780 && by["VP-050"].ch === true);
check("CSV に無い材料は消えず、そのまま", by["VP-020"].c === 980 && by["VP-020"].p === null && by["BD-01"].c === 1450);
check("小数の単価が入る", by["PEX-20"].c === 450.5);
check("単位・分類が空なら「式」「雑材」になる", by["NOUNIT"].unit === "式" && by["NOUNIT"].category === "雑材");

q = await db.query(`select count(*)::int n from cost_item_imports`);
check("取り込みの記録が 3 行", q.rows[0].n === 3);
q = await db.query(`select count(*)::int n from audit_log where action='cost_items.imported'`);
check("監査ログが 3 行", q.rows[0].n === 3);

const count = async () => (await db.query(`select (select count(*) from cost_items)::int a, (select count(*) from cost_item_imports)::int b`)).rows[0];
const before = await count();
await expectFail("単価 0 の行があると全体を取り消す", `select public.import_cost_items('bad.csv', '${rows([["NEW-1", "新しい材料", "", "本", 500, "雑材", ""], ["NEW-2", "単価ゼロ", "", "本", 0, "雑材", ""]])}'::jsonb)`);
await expectFail("同じ品番が 2 行あると拒否", `select public.import_cost_items('dup.csv', '${rows([["D-1", "a", "", "本", 1, "雑材", ""], ["D-1", "b", "", "本", 2, "雑材", ""]])}'::jsonb)`);
await expectFail("0 行は拒否", `select public.import_cost_items('empty.csv', '[]'::jsonb)`);
await expectFail("品名が空の行は拒否", `select public.import_cost_items('noname.csv', '${rows([["N-1", "  ", "", "本", 1, "雑材", ""]])}'::jsonb)`);
const after = await count();
check("失敗した取り込みは、材料も記録も増やさない", before.a === after.a && before.b === after.b, JSON.stringify({ before, after }));

await as(U(4));
q = await db.query(`select count(*)::int n from cost_items`);
check("現場リーダーには原価表が見えない", q.rows[0].n === 0);
await expectFail("現場リーダーは取り込めない", `select public.import_cost_items('x.csv', '${rows(BASE)}'::jsonb)`);
await as(U(2));
q = await db.query(`select count(*)::int n from cost_items`);
check("作業員には原価表が見えない", q.rows[0].n === 0);
await expectFail("作業員は直接も書けない", `insert into cost_items(tenant_id,code,name,cost_yen) values ('${T1}','X','x',1)`);

await as(U(3));
q = await db.query(`select count(*)::int n from cost_items`);
check("他社の事務には、さくらの原価表が見えない", q.rows[0].n === 0);
r = await imp("other.csv", [["VP-020", "他社の同じ品番", "", "本", 1, "雑材", ""]]);
check("他社が同じ品番を取り込むと、他社の新規になる", r.new_count === 1);
await expectFail("他社のテナントへ直接書けない", `insert into cost_items(tenant_id,code,name,cost_yen) values ('${T1}','HACK','x',1)`);

await as(U(1));
q = await db.query(`select cost_yen::float c, name from cost_items where code='VP-020'`);
check("さくらの VP-020 は他社の取り込みの影響を受けない", q.rows.length === 1 && q.rows[0].c === 980 && q.rows[0].name === "硬質塩ビ管 VP");

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
