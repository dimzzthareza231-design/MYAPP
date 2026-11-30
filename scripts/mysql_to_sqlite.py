"""Convert database/schemas/*.sql (MySQL) to SQLite/D1 into database/sqlite/."""
import re, sys, pathlib

SRC = pathlib.Path(__file__).resolve().parent.parent / "database" / "schemas"
DST = SRC.parent / "sqlite"

def enum_repl(m):
    col, vals, rest = m.group(1), m.group(2), m.group(3)
    return f"{col} TEXT{rest} CHECK ({col.strip()} IN ({vals}))"

def convert(sql: str) -> str:
    sql = re.sub(r"\s+ON UPDATE CURRENT_TIMESTAMP", "", sql, flags=re.I)
    sql = re.sub(r"\bAUTO_INCREMENT\b", "", sql, flags=re.I)
    sql = re.sub(r"\)\s*ENGINE\s*=[^;]*;", ");", sql, flags=re.I)
    sql = re.sub(r"\s+COMMENT\s+'[^']*'", "", sql, flags=re.I)
    sql = re.sub(r"\bUNSIGNED\b", "", sql, flags=re.I)
    sql = re.sub(r"\bJSON\b(?=\s*[,\n)]|\s+(NOT|DEFAULT|NULL))", "TEXT", sql)
    # ENUM column: "  name ENUM('a','b') <constraints>," -> TEXT ... CHECK
    sql = re.sub(r"^(\s*\w+)\s+ENUM\s*\(([^)]*)\)([^,\n]*?)(?=,?\s*(--.*)?$)",
                 enum_repl, sql, flags=re.I | re.M)
    # UNIQUE KEY name (cols) -> UNIQUE (cols); standalone KEY/INDEX lines dropped
    sql = re.sub(r"\bUNIQUE KEY\s+\w*\s*\(", "UNIQUE (", sql, flags=re.I)
    sql = re.sub(r"^\s*(KEY|INDEX)\s+\w+\s*\([^)]*\),?\s*\n", "", sql, flags=re.I | re.M)
    sql = re.sub(r",(\s*\n\s*\))", r"\1", sql)  # trailing comma before ')'
    # integer division in generated BMI -> real division
    sql = sql.replace("/100)", "/100.0)")
    sql = re.sub(r"\bCREATE TABLE\s+(?!IF NOT EXISTS)", "CREATE TABLE IF NOT EXISTS ", sql, flags=re.I)
    sql = re.sub(r"\bINSERT INTO\b", "INSERT OR IGNORE INTO", sql, flags=re.I)
    sql = re.sub(r"\bCURDATE\(\)", "date('now')", sql, flags=re.I)
    sql = re.sub(r"\bNOW\(\)", "datetime('now')", sql, flags=re.I)
    return sql

if __name__ == "__main__":
    DST.mkdir(exist_ok=True)
    for f in sorted(SRC.glob("*.sql")):
        (DST / f.name).write_text(convert(f.read_text()))
        print("converted", f.name)
