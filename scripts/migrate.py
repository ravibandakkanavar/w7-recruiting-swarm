"""Apply db/migrations/*.sql once each, in order. Usage: DATABASE_URL=... python scripts/migrate.py"""
import os
import pathlib

import psycopg

root = pathlib.Path(__file__).resolve().parent.parent
with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
    conn.execute("SELECT pg_advisory_xact_lock(72001)")
    conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())")
    conn.execute("ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY")
    done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
    for f in sorted((root / "db/migrations").glob("*.sql")):
        if f.name in done:
            continue
        conn.execute(f.read_text())
        conn.execute("INSERT INTO schema_migrations(name) VALUES (%s)", (f.name,))
        print("applied", f.name)
print("migrations up to date")
