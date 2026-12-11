import os
import tempfile

_temp = tempfile.mkdtemp()
_postgres_test = os.environ.get("MEDAUDIT_TEST_POSTGRES_URL")

if _postgres_test:
    from sqlalchemy import create_engine, inspect, text
    from sqlalchemy.engine import make_url

    parsed = make_url(_postgres_test)
    if (
        parsed.get_backend_name() != "postgresql"
        or parsed.host not in ("127.0.0.1", "localhost", "::1")
        or not (parsed.database or "").endswith("_test")
    ):
        raise RuntimeError("Refusing non-local or non-test PostgreSQL URL")
    probe = create_engine(_postgres_test)
    try:
        with probe.connect() as con:
            for table in inspect(con).get_table_names():
                if table == "alembic_version":
                    continue
                quoted = con.dialect.identifier_preparer.quote(table)
                if con.execute(text("SELECT 1 FROM " + quoted + " LIMIT 1")).first():
                    raise RuntimeError(
                        "Test database must contain no application records"
                    )
    finally:
        probe.dispose()
    os.environ["DATABASE_URL"] = _postgres_test
else:
    os.environ["DATABASE_URL"] = f"sqlite:///{_temp}/test.db"

os.environ["MEDAUDIT_DATA"] = _temp
os.environ["MEDAUDIT_WORKER"] = "0"
os.environ["MEDAUDIT_SETUP_CODE"] = "test-setup-secret"
os.environ["MEDAUDIT_EXTRA_HOSTS"] = "testserver"
