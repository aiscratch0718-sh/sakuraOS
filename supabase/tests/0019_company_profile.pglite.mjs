// 0019_company_profile.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// 実行方法(リポジトリ外の作業フォルダで):
//   npm init -y && npm install @electric-sql/pglite@0.2
//   node <このファイル> <リポジトリのパス>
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
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),('${U(3)}','${T2}','他社 次郎','office');`);
const sql = fs.readFileSync(`${repo}/supabase/migrations/0019_company_profile.sql`, "utf8");
await run("0019", sql);
await run("0019 をもう一度流しても通る", sql);
await run("権限", `grant usage on schema public, auth to authenticated; grant all on all tables in schema public, auth to authenticated; grant all on all sequences in schema public to authenticated;`);

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role authenticated;`); };
const J = (o) => JSON.stringify(o).replace(/'/g, "''");
const save = (o) => `select public.save_company_profile('${J(o)}'::jsonb)`;
const base = {
  company_name: " さくら株式会社 ", representative: "代表取締役 桜 太郎", postal_code: "980-0000", address: "宮城県仙台市青葉区中央1-1-1",
  tel: "022-000-0000", fax: "022-000-0001", email: "info@example.jp", registration_number: "t1234567890123",
  bank_name: "七十七銀行", bank_branch: "本店", bank_account_type: "普通", bank_account_number: "1234567", bank_account_holder: "サクラ(カ",
};

await as(U(1));
await run("事務が保存する", save(base));
let q = await db.query(`select company_name, registration_number, updated_by from company_profiles`);
check("前後の空白を取り、登録番号は大文字にそろう", q.rows[0].company_name === "さくら株式会社" && q.rows[0].registration_number === "T1234567890123" && q.rows[0].updated_by === U(1), JSON.stringify(q.rows[0]));
await run("2 回目の保存(上書き)", save({ ...base, tel: "022-111-1111" }));
q = await db.query(`select count(*)::int n, max(tel) tel from company_profiles`);
check("何度保存しても 1 行のまま", q.rows[0].n === 1 && q.rows[0].tel === "022-111-1111");
q = await db.query(`select count(*)::int n from audit_log where action='company_profile.updated'`);
check("監査ログが 2 行", q.rows[0].n === 2);
await run("空でよい項目は空で保存できる", save({ company_name: "さくら株式会社" }));
q = await db.query(`select registration_number, bank_account_type, tel from company_profiles`);
check("空にした項目は空になる", q.rows[0].registration_number === "" && q.rows[0].tel === "");

await expectFail("会社名が空は拒否", save({ ...base, company_name: "  " }));
await expectFail("登録番号の桁が違うと拒否", save({ ...base, registration_number: "T123" }));
await expectFail("郵便番号の形が違うと拒否", save({ ...base, postal_code: "98-00" }));
await expectFail("口座種別は 普通 / 当座 だけ", save({ ...base, bank_account_type: "貯蓄" }));
await expectFail("口座番号は数字だけ", save({ ...base, bank_account_number: "12-34" }));
q = await db.query(`select company_name, tel from company_profiles`);
check("失敗した保存は、前の内容のまま", q.rows[0].company_name === "さくら株式会社" && q.rows[0].tel === "");
q = await db.query(`select count(*)::int n from audit_log where action='company_profile.updated'`);
check("失敗した保存は、監査ログも増えない", q.rows[0].n === 3);

await as(U(2));
q = await db.query(`select company_name from company_profiles`);
check("作業員も読める(書類に印字する公開情報)", q.rows.length === 1);
await expectFail("作業員は保存できない", save(base));
await db.exec(`update company_profiles set company_name='書き換え'`);
await as(U(1));
q = await db.query(`select company_name from company_profiles`);
check("作業員は直接も書き換えられない", q.rows[0].company_name === "さくら株式会社");

await as(U(3));
q = await db.query(`select count(*)::int n from company_profiles`);
check("他社からは、さくらの自社情報は見えない", q.rows[0].n === 0);
await run("他社は自社の行を作れる", save({ ...base, company_name: "他社株式会社" }));
await as(U(1));
q = await db.query(`select company_name from company_profiles`);
check("さくらには自社の 1 行だけ見え、他社の保存の影響を受けない", q.rows.length === 1 && q.rows[0].company_name === "さくら株式会社");

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
