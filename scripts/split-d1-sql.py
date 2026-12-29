"""Split parts-d1.db into numbered SQL files for `cf d1 migrations apply`.

    python3 scripts/split-d1-sql.py <parts-d1.db> <outdir> <MB per file>

<outdir> is replaced. See worker/README.md."""
import sqlite3,sys,shutil
from pathlib import Path
src,out,mb=sys.argv[1],Path(sys.argv[2]),float(sys.argv[3])
shutil.rmtree(out,ignore_errors=True); out.mkdir(parents=True)
db=sqlite3.connect(f"file:{src}?mode=ro",uri=True)
cols=[r[1] for r in db.execute("PRAGMA table_info(parts)")]
schema=db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='parts'").fetchone()[0]
n=1
def write(name,sql):
    global n; (out/f"{n:04d}_{name}.sql").write_text(sql,encoding="utf-8"); n+=1
write("schema",schema.replace("CREATE TABLE parts","CREATE TABLE IF NOT EXISTS parts")+";\n")
STMT=90_000                       # D1 allows 100 KB per statement
head=f"INSERT OR IGNORE INTO parts({','.join(cols)}) VALUES\n"
buf=[];size=0;stm=[];ssize=len(head);rows=0
def endstmt():
    global stm,ssize,size
    if stm:
        s=head+",\n".join(stm)+";\n"; buf.append(s); size+=len(s.encode()); stm=[]; ssize=len(head)
for r in db.execute("SELECT "+"||','||".join(f"quote({c})" for c in cols)+" FROM parts ORDER BY rowid"):
    t="("+r[0]+")"; b=len(t.encode())+2; assert "\0" not in t
    if ssize+b>STMT: endstmt()
    if size>mb*1e6: write("parts","".join(buf)); buf=[];size=0
    stm.append(t); ssize+=b; rows+=1
endstmt()
if buf: write("parts","".join(buf))
write("fts","""CREATE VIRTUAL TABLE IF NOT EXISTS parts_fts USING fts5(
  lcsc, mfr, description, manufacturer, content='parts', content_rowid='rowid');
INSERT INTO parts_fts(parts_fts) VALUES('rebuild');
""")
for i,c in (("ix_pkg","package"),("ix_cat","category"),("ix_stock","stock")): write(i,f"CREATE INDEX IF NOT EXISTS {i} ON parts({c});\n")
print(rows,"rows",n-1,"files",sum(f.stat().st_size for f in out.iterdir())//1_000_000,"MB")
