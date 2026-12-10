import json, os, re, decimal, datetime, snowflake.connector
from concurrent.futures import ThreadPoolExecutor
snowflake.connector.paramstyle = 'qmark'
con = snowflake.connector.connect(account=os.environ['SNOWFLAKE_ACCOUNT'], host=os.environ['SNOWFLAKE_HOST'], authenticator='oauth',
    token=open(os.environ['SNOWFLAKE_TOKEN_FILE_PATH']).read().strip(), warehouse='ADAPTIVE_WH', role=os.environ.get('SNOWFLAKE_ROLE'))
q = json.load(open('queries.json'))
cur0 = con.cursor(); cur0.execute("USE SCHEMA DEMO.MANUFACTURING")
ddl = cur0.execute("SELECT GET_DDL('VIEW','DEMO.MANUFACTURING.V_MACHINE_HEALTH')").fetchone()[0]
body = ddl[ddl.index(' as\n')+4:].rstrip().rstrip(';')
body = body.replace('CURRENT_TIMESTAMP()::TIMESTAMP_NTZ', "'2026-11-27 06:00:00'::TIMESTAMP_NTZ").replace('CURRENT_DATE()', "'2026-11-27'::DATE")
for x in q.values(): x['sql'] = x['sql'].replace('DEMO.MANUFACTURING.V_MACHINE_HEALTH', '(' + body + ')')
NUM = re.compile(r'^-?\d+(\.\d+)?(e[-+]?\d+)?$', re.I)
def norm(v):
    if isinstance(v, decimal.Decimal): return float(v) if v % 1 else int(v)
    if isinstance(v, (datetime.date, datetime.datetime)): return v.isoformat()
    if isinstance(v, str) and NUM.match(v): return float(v) if re.search(r'[.eE]', v) else int(v)
    if isinstance(v, (dict, list)): return json.dumps(v)
    return v
def run(item):
    k, x = item
    cur = con.cursor()
    cur.execute(x['sql'], x['binds'] or None)
    cols = [c[0].lower() for c in cur.description]
    return k, [{c: norm(v) for c, v in zip(cols, r)} for r in cur.fetchall()]
with ThreadPoolExecutor(8) as ex: res = dict(ex.map(run, q.items()))
json.dump(res, open('results.json', 'w'))
print(len(res), sum(len(v) for v in res.values()))
