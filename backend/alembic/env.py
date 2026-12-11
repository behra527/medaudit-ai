from alembic import context
from app.db import engine, Base

if context.is_offline_mode():
    context.configure(
        url=engine.url.render_as_string(hide_password=False),
        target_metadata=Base.metadata,
        literal_binds=True,
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    with engine.connect() as conn:
        if conn.dialect.name == "sqlite":
            # SQLite table recreation requires FK checks deferred outside the migration transaction.
            if conn.exec_driver_sql("PRAGMA foreign_key_check").fetchone():
                raise RuntimeError(
                    "Existing foreign key violation; restore or repair before migration"
                )
            conn.commit()
            conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
            conn.commit()
            try:
                conn.exec_driver_sql("BEGIN IMMEDIATE")
                context.configure(
                    connection=conn,
                    target_metadata=Base.metadata,
                    transactional_ddl=True,
                )
                with context.begin_transaction():
                    context.run_migrations()
                if conn.exec_driver_sql("PRAGMA foreign_key_check").fetchone():
                    raise RuntimeError("Migration would violate foreign keys")
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
            finally:
                conn.exec_driver_sql("PRAGMA foreign_keys=ON")
                conn.commit()
        else:
            context.configure(connection=conn, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
