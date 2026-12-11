"""Local backups with integrity checking. Restoration is an offline operator action."""

import json, base64, os, sys, zipfile, hashlib
from sqlalchemy import select, func
from sqlalchemy.orm import undefer
from .db import *

TABLES = [
    User,
    Case,
    Document,
    Finding,
    Job,
    Event,
    Setting,
    Report,
    SourceSpan,
    ClinicalFact,
    ModelRegistry,
]


def decode(v):
    return (
        base64.b64decode(v["__bytes__"], validate=True)
        if isinstance(v, dict) and set(v) == {"__bytes__"}
        else v
    )


def file_digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


MAX_BACKUP_JSON = (
    512 * 1024 * 1024
)  # bounded format; use external PostgreSQL backup for larger deployments


def make_backup(s):
    folder = DATA / "backups"
    folder.mkdir(exist_ok=True)
    name = "backup-" + uid() + ".zip"
    p = folder / name
    tmp = p.with_suffix(".tmp")
    # PostgreSQL snapshot transaction: all related rows come from the same database snapshot.
    with engine.connect() as conn:
        if conn.dialect.name == "postgresql":
            conn = conn.execution_options(isolation_level="REPEATABLE READ")
        with conn.begin():
            if conn.dialect.name == "sqlite":
                conn.exec_driver_sql("BEGIN")
            from sqlalchemy.orm import Session as OrmSession

            with OrmSession(bind=conn) as snapshot:
                rows = {
                    cls.__tablename__: [
                        {
                            c.name: (
                                {"__bytes__": base64.b64encode(v).decode()}
                                if isinstance(v := getattr(r, c.name), bytes)
                                else v
                            )
                            for c in cls.__table__.columns
                        }
                        for r in snapshot.scalars(select(cls).options(undefer("*")))
                    ]
                    for cls in TABLES
                }
    raw = json.dumps(rows).encode()
    if len(raw) > MAX_BACKUP_JSON:
        raise ValueError("Backup exceeds supported snapshot size")
    manifest = {
        "format": 2,
        "created": now(),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "counts": {k: len(v) for k, v in rows.items()},
    }
    try:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("database.json", raw)
            z.writestr("manifest.json", json.dumps(manifest))
        verify_backup(tmp)
        os.replace(tmp, p)
        try:
            os.chmod(p, 0o600)
        except OSError:
            pass
    finally:
        tmp.unlink(missing_ok=True)
    return name


def verify_backup(path):
    with zipfile.ZipFile(path) as z:
        members = z.infolist()
        names = [x.filename for x in members]
        if len(set(names)) != len(names) or set(names) not in (
            {"database.json"},
            {"database.json", "manifest.json"},
        ):
            raise ValueError("Unexpected backup members")
        if z.getinfo("database.json").file_size > MAX_BACKUP_JSON or any(
            x.file_size > 65536 for x in members if x.filename == "manifest.json"
        ):
            raise ValueError("Backup exceeds verification limits")
        if z.testzip():
            raise ValueError("Damaged ZIP member")
        raw = z.read("database.json")
        rows = json.loads(raw)
        if "manifest.json" in z.namelist():
            manifest = json.loads(z.read("manifest.json"))
            if manifest["sha256"] != hashlib.sha256(raw).hexdigest() or manifest[
                "counts"
            ] != {k: len(v) for k, v in rows.items()}:
                raise ValueError("Backup manifest mismatch")
        else:
            manifest = {"format": 1, "counts": {k: len(v) for k, v in rows.items()}}
    for cls in TABLES:
        key = cls.__tablename__
        if key not in rows and key not in (
            "reports",
            "source_spans",
            "clinical_facts",
            "model_registry",
        ):
            raise ValueError("Missing table " + key)
        for row in rows.get(key, []):
            if set(row) != {c.name for c in cls.__table__.columns}:
                raise ValueError("Unexpected schema " + key)
    for key, field in [("documents", "original"), ("reports", "content")]:
        for row in rows.get(key, []):
            if hashlib.sha256(decode(row[field])).hexdigest() != row["checksum"]:
                raise ValueError("Record checksum mismatch: " + key)
    return manifest, rows


def restore(s, path):
    if any(s.scalar(select(func.count()).select_from(cls)) for cls in TABLES):
        raise ValueError("Refusing to restore into non-empty database")
    _, rows = verify_backup(path)
    for cls in TABLES:
        for row in rows.get(cls.__tablename__, []):
            s.add(cls(**{k: decode(v) for k, v in row.items()}))
        s.flush()
    if "source_spans" not in rows or "clinical_facts" not in rows:
        from .evidence_store import backfill

        backfill(s)
    s.commit()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("restore", "verify"):
        raise SystemExit(
            "Usage: python -m app.backup verify|restore PATH (restore to empty database only; stop API first)"
        )
    if sys.argv[1] == "verify":
        print(json.dumps(verify_backup(sys.argv[2])[0], indent=2))
    else:
        init()
        with Session() as s:
            restore(s, sys.argv[2])
            print("Restored. All users must sign in again.")
