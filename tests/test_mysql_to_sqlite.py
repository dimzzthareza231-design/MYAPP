"""Unit test konverter skema MySQL -> SQLite (python3 -m unittest discover tests)."""
import importlib.util, pathlib, sqlite3, unittest

spec = importlib.util.spec_from_file_location(
    "conv", pathlib.Path(__file__).resolve().parents[1] / "scripts" / "mysql_to_sqlite.py")
conv = importlib.util.module_from_spec(spec); spec.loader.exec_module(conv)

MYSQL = """CREATE TABLE t (
    id VARCHAR(10) PRIMARY KEY,
    status ENUM('A', 'B') DEFAULT 'A',
    data JSON,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_t (id, status)
);
INSERT INTO t (id, status) VALUES ('1', 'B');"""

class ConverterTest(unittest.TestCase):
    def test_output_runs_on_sqlite(self):
        db = sqlite3.connect(":memory:")
        db.executescript(conv.convert(MYSQL))
        self.assertEqual(db.execute("select status from t").fetchone()[0], "B")

    def test_enum_becomes_check(self):
        db = sqlite3.connect(":memory:")
        db.executescript(conv.convert(MYSQL))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("insert into t (id, status) values ('2', 'X')")

    def test_all_repo_schemas_convert(self):
        for f in sorted(conv.SRC.glob("*.sql")):
            sqlite3.connect(":memory:").executescript(conv.convert(f.read_text()))

if __name__ == "__main__":
    unittest.main()
