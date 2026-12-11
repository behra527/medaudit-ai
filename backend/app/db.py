import os, uuid, datetime
from pathlib import Path
from sqlalchemy import (
    create_engine,
    String,
    JSON,
    LargeBinary,
    ForeignKey,
    UniqueConstraint,
    DateTime,
    Boolean,
    Index,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from dotenv import load_dotenv

load_dotenv()
DATA = Path(os.getenv("MEDAUDIT_DATA", "data")).resolve()
DATA.mkdir(parents=True, exist_ok=True)
URL = os.getenv("DATABASE_URL", "sqlite:///" + str(DATA / "medaudit.db"))
engine = create_engine(
    URL,
    connect_args={"check_same_thread": False, "timeout": 30}
    if URL.startswith("sqlite")
    else {},
    pool_pre_ping=True,
)
if URL.startswith("sqlite"):
    from sqlalchemy import event

    @event.listens_for(engine, "connect")
    def _fk(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=30000")
        conn.execute("PRAGMA journal_mode=WAL")


Session = sessionmaker(engine, expire_on_commit=False)


def begin_write(s):
    """SQLite has no row-level FOR UPDATE; reserve its writer before reading state."""
    if s.bind.dialect.name == "sqlite":
        s.connection().exec_driver_sql("BEGIN IMMEDIATE")


def uid():
    return str(uuid.uuid4())


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    department: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(30))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    password: Mapped[str] = mapped_column(String(256))
    recovery: Mapped[str] = mapped_column(String(256))
    created: Mapped[str] = mapped_column(String(40), default=now)


class Token(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    expires: Mapped[str] = mapped_column(String(40))
    __table_args__ = (Index("ix_sessions_user_expiry", "user_id", "expires"),)


class Case(Base):
    __tablename__ = "cases"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    owner: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    code: Mapped[str] = mapped_column(String(100))
    label: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(30), default="new")
    created: Mapped[str] = mapped_column(String(40), default=now)
    __table_args__ = (
        UniqueConstraint("owner", "code"),
        Index("ix_cases_owner_status", "owner", "status"),
    )


class Document(Base):
    __tablename__ = "documents"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(ForeignKey("cases.id"), index=True)
    checksum: Mapped[str] = mapped_column(String(64))
    filename: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str] = mapped_column(String(50))
    original: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    payload: Mapped[dict] = mapped_column(JSON)
    __table_args__ = (Index("ix_documents_case_checksum", "case_id", "checksum"),)


class Finding(Base):
    __tablename__ = "findings"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    case_id: Mapped[str] = mapped_column(ForeignKey("cases.id"), index=True)
    payload: Mapped[dict] = mapped_column(JSON)


class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(ForeignKey("cases.id"), index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"))
    status: Mapped[str] = mapped_column(String(20), index=True, default="queued")
    payload: Mapped[dict] = mapped_column(JSON)
    __table_args__ = (Index("ix_jobs_case_status", "case_id", "status"),)


class Event(Base):
    __tablename__ = "events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str | None] = mapped_column(
        ForeignKey("cases.id"), nullable=True, index=True
    )
    actor: Mapped[str] = mapped_column(String(100))
    action: Mapped[str] = mapped_column(String(50))
    created: Mapped[str] = mapped_column(String(40), default=now)
    payload: Mapped[dict] = mapped_column(JSON)
    __table_args__ = (
        Index("ix_events_action_created", "action", "created"),
        Index("ix_events_case_action_created", "case_id", "action", "created"),
    )


class Setting(Base):
    __tablename__ = "settings"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    payload: Mapped[dict] = mapped_column(JSON)


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(ForeignKey("cases.id"), index=True)
    version: Mapped[int] = mapped_column()
    created: Mapped[str] = mapped_column(String(40), default=now)
    creator: Mapped[str] = mapped_column(String(100))
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    checksum: Mapped[str] = mapped_column(String(64))
    __table_args__ = (UniqueConstraint("case_id", "version"),)


def init():
    Base.metadata.create_all(engine)


class SourceSpan(Base):
    __tablename__ = "source_spans"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    page: Mapped[int] = mapped_column()
    payload: Mapped[dict] = mapped_column(JSON)


class ClinicalFact(Base):
    __tablename__ = "clinical_facts"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    source_span_id: Mapped[str] = mapped_column(
        ForeignKey("source_spans.id"), index=True
    )
    payload: Mapped[dict] = mapped_column(JSON)


class ModelRegistry(Base):
    __tablename__ = "model_registry"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    payload: Mapped[dict] = mapped_column(JSON)
