import os,json,snowflake.connector
tok=open('/snowflake/session/token').read().strip()
c=snowflake.connector.connect(account=os.environ['SNOWFLAKE_ACCOUNT'],host=os.environ['SNOWFLAKE_HOST'],authenticator='oauth',token=tok,role='SYSADMIN',warehouse='ADAPTIVE_WH',database='DEMO',schema='AIRPORT')
cur=c.cursor(snowflake.connector.DictCursor)
gates=[{"id":r["GATE_ID"],"terminal":r["TERMINAL"],"pier":r["PIER"],"type":r["GATE_TYPE"],"x":int(r["X"]),"y":int(r["Y"]),"maxBody":r["MAX_BODY"]} for r in cur.execute("select * from GATES order by GATE_ID")]
zones=[{"id":r["ZONE_ID"],"name":r["ZONE_NAME"],"type":r["ZONE_TYPE"],"terminal":r["TERMINAL"],"capacity":r["CAPACITY_PER_HR"],"x":r["X"],"y":r["Y"]} for r in cur.execute("select * from BAGGAGE_ZONES order by ZONE_ID")]
rwys=[{"id":r["RUNWAY_ID"],"designator":r["DESIGNATOR"],"use":r["PRIMARY_USE"],"x1":r["X1"],"y1":r["Y1"],"x2":r["X2"],"y2":r["Y2"]} for r in cur.execute("select * from RUNWAYS order by RUNWAY_ID")]
cps=[{"id":r["CHECKPOINT_ID"],"type":r["CHECKPOINT_TYPE"],"terminal":r["TERMINAL"],"x":int(r["X"]),"y":int(r["Y"])} for r in cur.execute("select distinct CHECKPOINT_ID,CHECKPOINT_TYPE,TERMINAL,X,Y from PAX_FLOW order by 1")]
spine={"A":360,"B":560,"C":1040,"D":1240}
geo={
 "source":"Generated from DEMO.AIRPORT.GATES / BAGGAGE_ZONES / RUNWAYS / PAX_FLOW",
 "width":1600,"height":980,
 "runways":rwys,
 "taxiway":{"y":205,"x1":120,"x2":1480},
 "rwyLinks":[{"x":150,"y1":150,"y2":205},{"x":1450,"y1":150,"y2":205},{"x":1100,"y1":70,"y2":205},{"x":700,"y1":70,"y2":205}],
 "departure":{"lineupX":150,"rotateX":1100,"exitX":1650},
 "arrival":{"startX":-160,"startY":30,"touchX":260,"exitX":1100},
 "terminals":[{"id":"T1","x":280,"y":440,"w":360,"h":120},{"id":"T2","x":960,"y":440,"w":360,"h":120}],
 "piers":[{"id":p,"terminal":"T1" if p in "AB" else "T2","x":spine[p]-14,"y":240,"w":28,"h":200,"anchorX":spine[p],"anchorY":430} for p in "ABCD"],
 "remoteApron":{"x":670,"y":255,"w":260,"h":180,"anchorX":800,"anchorY":430},
 "baggageHall":{"x":280,"y":620,"w":1040,"h":200},
 "reclaimHall":{"x":280,"y":860,"w":1040,"h":80},
 "gates":gates,"zones":zones,"checkpoints":cps,
}
p=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","app","lib","snw-geometry.json")
open(p,"w").write(json.dumps(geo,indent=1))
print(len(gates),len(zones),len(rwys),len(cps))
