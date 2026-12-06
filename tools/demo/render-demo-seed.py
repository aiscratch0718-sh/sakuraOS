"""supabase/demo/demo-seed.template.sql に基準日と原価表を埋めて、本番に流す SQL を出す。

  python -X utf8 tools/demo/render-demo-seed.py [基準日 YYYY-MM-DD] > 出力先.sql
"""
import datetime, json, pathlib, sys

root = pathlib.Path(__file__).resolve().parents[2]
base = sys.argv[1] if len(sys.argv) > 1 else datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat()
datetime.date.fromisoformat(base)
costs = json.loads((root / "tools/demo/cost-items-before.json").read_text(encoding="utf-8"))
packed = ";".join("|".join([c["code"], c["name"], c["spec"], c["unit"], str(c["cost"]), c["category"], c["supplier"]]) for c in costs)
assert "'" not in packed and "|" not in "".join(str(v) for c in costs for v in c.values())
sql = (root / "supabase/demo/demo-seed.template.sql").read_text(encoding="utf-8")
sys.stdout.write(sql.replace("__BASE__", base).replace("__COSTS__", packed))
