import os, shutil, secrets, hashlib, datetime, io, re, threading, time, json, zipfile, base64
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import (
    Query as QueryParam,
    FastAPI,
    Depends,
    HTTPException,
    UploadFile,
    File,
    Form,
    Request,
    Response,
)
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, delete, func, update
from sqlalchemy.exc import IntegrityError, OperationalError
from .security import LocalSecurity
from argon2 import PasswordHasher
from .db import *
from .clinical import (
    extract,
    compare,
    retrieve,
    answer,
    model_status,
    MODEL,
    EMBED,
    prepare_index,
    Budget,
    Cancelled,
    evidence_revision,
    model_inventory,
)
from .case_metadata import summarize
from .evidence_store import sync_document, register_configured

ph = PasswordHasher()
DUMMY_PASSWORD_HASH = ph.hash(secrets.token_urlsafe(32))
LIMIT = 15 * 1024 * 1024


def fail(status, msg):
    raise HTTPException(status, msg)


def db(request: Request):
    with Session() as s:
        # Reserve SQLite's single writer before authorization/state reads. Slow local AI,
        # diagnostics and backup use separate transactions rather than holding it during I/O.
        path = request.url.path
        if request.method not in ("GET", "HEAD", "OPTIONS") and not (
            path.endswith(
                (
                    "/ask",
                    "/search",
                    "/probe",
                    "/evaluation/run",
                    "/backup",
                    "/agent-audit/run",
                )
            )
        ):
            begin_write(s)
        yield s


def hash_token(t):
    return hashlib.sha256(t.encode()).hexdigest()


def verify(h, p):
    try:
        return ph.verify(h, p)
    except Exception:
        return False


def authenticated_user(request, s, lock=False):
    token = request.cookies.get("medaudit_session", "")
    t = s.get(Token, hash_token(token)) if token else None
    if not t or t.expires <= now():
        fail(401, "Session expired. Sign in again.")
    u = (
        s.scalar(
            select(User)
            .where(User.id == t.user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if lock
        else s.get(User, t.user_id)
    )
    if lock:
        # Reset/deactivation may have revoked the session while waiting for the account lock.
        t = s.get(Token, hash_token(token), populate_existing=True)
        if not t or t.expires <= now():
            fail(401, "Session expired. Sign in again.")
    if not u or not u.active:
        fail(401, "Session expired. Sign in again.")
    return u


def current(request: Request, s=Depends(db)):
    lock = request.method not in (
        "GET",
        "HEAD",
        "OPTIONS",
    ) and not request.url.path.endswith(
        ("/ask", "/search", "/probe", "/evaluation/run", "/backup", "/agent-audit/run")
    )
    return authenticated_user(request, s, lock)


def admin(u=Depends(current)):
    if u.role != "administrator":
        fail(403, "Administrator required")
    return u


def reviewer(u=Depends(current)):
    if u.role != "clinical_reviewer":
        fail(403, "Clinical reviewer required")
    return u


def scoped(s, u, id, write=False, allow_closed=False):
    c = (
        s.scalar(
            select(Case)
            .where(Case.id == id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if write
        else s.get(Case, id)
    )
    if (
        not c
        or c.status == "discarded"
        or c.owner != u.id
        or u.role != "clinical_reviewer"
    ):
        fail(404, "Case not found")
    if write and not allow_closed and c.status in ("archived", "completed"):
        fail(409, "Case is read-only; reopen it before making changes")
    return c


def pub(u):
    return dict(
        id=u.id,
        name=u.name,
        email=u.email,
        role=u.role,
        department=u.department,
        active=u.active,
        createdAt=u.created,
    )


def log(s, u, action, case=None, payload=None):
    s.add(
        Event(
            actor=u.name if u else "System",
            action=action,
            case_id=case,
            payload=dict(payload or {}) | ({"actor_id": u.id} if u else {}),
        )
    )


def runtime_settings(s):
    row = s.get(Setting, "runtime")
    return dict(uploadLimitMB=15, sessionHours=8, **{}) | (row.payload if row else {})


def commit(s):
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        fail(409, "Record already exists or conflicts with another operation")


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)


class Account(Credentials):
    name: str = Field(min_length=1, max_length=100)
    department: str = Field(default="", max_length=100)


class Reset(Credentials):
    code: str = Field(min_length=1, max_length=128)


class Password(BaseModel):
    password: str = Field(min_length=12, max_length=128)


class ChangePassword(Password):
    current_password: str = Field(min_length=1, max_length=128)


class UserPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    department: str | None = Field(default=None, max_length=100)
    active: bool | None = None


class CaseInput(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=180)


class Review(BaseModel):
    status: str
    notes: str = Field(default="", max_length=4000)


class Query(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    requestId: str | None = Field(default=None, pattern=r"^[a-f0-9-]{36}$")


class SettingsPatch(BaseModel):
    uploadLimitMB: int = Field(ge=1, le=15)
    sessionHours: int = Field(ge=1, le=24)


class Assignment(BaseModel):
    reviewer_id: str = Field(min_length=1, max_length=36)


class ProfilePatch(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    department: str = Field(default="", max_length=100)


def password(p):
    if len(p) < 12:
        fail(422, "Use at least 12 characters")


def new_user(s, a, role):
    password(a.password)
    email = a.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or not a.name.strip():
        fail(422, "Valid name and email required")
    code = secrets.token_urlsafe(32)
    u = User(
        email=email,
        name=a.name.strip(),
        department=a.department.strip(),
        role=role,
        password=ph.hash(a.password),
        recovery=ph.hash(code),
    )
    s.add(u)
    s.flush()
    return u, code


def rotate(s, u, p):
    password(p)
    code = secrets.token_urlsafe(32)
    u.password = ph.hash(p)
    u.recovery = ph.hash(code)
    s.execute(delete(Token).where(Token.user_id == u.id))
    return code


# Dedicated single-process durable worker. API startup resets interrupted jobs; run only one API instance.
def process_one():
    with Session() as s:
        begin_write(s)
        queue = s.get(Setting, "queue_control")
        if queue and queue.payload.get("paused"):
            return False
        candidate = s.execute(
            select(Job.id, Job.case_id)
            .join(Case, Case.id == Job.case_id)
            .where(
                Job.status == "queued",
                Case.status.not_in(("archived", "completed", "discarded")),
            )
            .order_by(
                func.coalesce(
                    Job.payload["createdAt"].as_string(),
                    Job.payload["startedAt"].as_string(),
                ),
                Job.id,
            )
            .limit(1)
        ).first()
        if not candidate:
            return False
        c = s.scalar(select(Case).where(Case.id == candidate.case_id).with_for_update())
        j = s.scalar(
            select(Job)
            .where(Job.id == candidate.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if (
            not c
            or c.status in ("archived", "completed", "discarded")
            or not j
            or j.status != "queued"
        ):
            return False
        j.status = "running"
        j.payload = dict(j.payload, status="running", progress=20, startedAt=now())
        d = s.get(Document, j.document_id)
        d.payload = dict(d.payload, processingState="extracting")
        _ = d.original
        s.commit()
        jid = j.id
        try:
            extracted = extract(d)
            begin_write(s)
            c = s.scalar(
                select(Case)
                .where(Case.id == j.case_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            j = s.scalar(
                select(Job)
                .where(Job.id == jid)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if j.status != "running":
                s.rollback()
                return True
            d = s.get(Document, j.document_id, populate_existing=True)
            d.payload = extracted
            sync_document(s, d)
            parent_id = d.payload.get("replacesDocumentId")
            if parent_id:
                parent = s.get(Document, parent_id)
                if (
                    not parent
                    or parent.case_id != j.case_id
                    or parent.payload["type"] != d.payload["type"]
                    or parent.payload["processingState"] not in ("indexed", "rejected")
                ):
                    raise ValueError("Invalid replacement parent")
                if parent.payload["processingState"] == "indexed":
                    reason = "Superseded by successfully processed version " + str(
                        d.payload["version"]
                    )
                    parent.payload = dict(
                        parent.payload,
                        processingState="rejected",
                        rejectionReason=reason,
                        semanticIndexReady=False,
                        supersededByDocumentId=d.id,
                    )
                    retire_document_findings(s, parent, reason, None)
                else:
                    parent.payload = dict(parent.payload, supersededByDocumentId=d.id)
                log(
                    s,
                    None,
                    "document_superseded",
                    j.case_id,
                    {
                        "document_id": parent.id,
                        "replaces_document_id": parent.id,
                        "replacement_document_id": d.id,
                        "version": d.payload["version"],
                    },
                )
            s.flush()
            docs = [
                r.payload
                for r in s.scalars(
                    select(Document).where(Document.case_id == j.case_id)
                )
                if r.payload["processingState"] == "indexed"
            ]
            for f in compare(j.case_id, docs):
                if not s.get(Finding, f["id"]):
                    s.add(Finding(id=f["id"], case_id=j.case_id, payload=f))
            c = s.get(Case, j.case_id)
            if c.status not in ("archived", "completed", "discarded"):
                c.status = "in_review"
            d.payload = dict(d.payload, semanticIndexReady=False)
            j.status = "completed"
            j.payload = dict(
                j.payload, status="completed", progress=100, completedAt=now()
            )
            log(s, None, "document_processed", j.case_id, {"document_id": d.id})
            s.commit()
        except Exception as e:
            s.rollback()
            begin_write(s)
            j = s.get(Job, jid)
            s.scalar(select(Case).where(Case.id == j.case_id).with_for_update())
            j = s.scalar(
                select(Job)
                .where(Job.id == jid)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if j.status != "running":
                s.rollback()
                return True
            d = s.get(Document, j.document_id)
            j.status = "failed"
            j.payload = dict(
                j.payload,
                status="failed",
                errorMessage=(
                    "Document integrity check failed"
                    if str(e) == "Document integrity check failed"
                    else str(e)
                    if isinstance(e, ValueError)
                    and str(e).startswith(("OCR ", "Scan "))
                    else "Document could not be processed. Check file format, extractable text and processing limits."
                ),
                completedAt=now(),
            )
            d.payload = dict(d.payload, processingState="failed")
            s.commit()
            return True
        case_id = j.case_id
        doc_id = d.id
        s.rollback()
        # No database transaction or case lock held during local embedding calls.
        ready = prepare_index(docs)
        try:
            with Session() as status_session:
                begin_write(status_session)
                c = status_session.scalar(
                    select(Case).where(Case.id == case_id).with_for_update()
                )
                if c and evidence_revision(
                    active_docs(status_session, case_id)
                ) == evidence_revision(docs):
                    row = status_session.get(Document, doc_id)
                    if row and row.payload.get("processingState") == "indexed":
                        row.payload = dict(row.payload, semanticIndexReady=ready)
                        status_session.commit()
        except Exception:
            pass  # Index is a rebuildable cache; extraction remains committed.
    return True


_worker_state = {"lastHeartbeat": None, "phase": "not_started", "lastErrorAt": None}


def worker(stop):
    _worker_state.update(phase="idle", lastHeartbeat=now())
    while not stop.is_set():
        try:
            _worker_state.update(phase="checking_or_processing", lastHeartbeat=now())
            worked = process_one()
            _worker_state.update(phase="idle", lastHeartbeat=now())
            if not worked:
                stop.wait(1)
        except Exception:
            _worker_state.update(phase="error", lastHeartbeat=now(), lastErrorAt=now())
            stop.wait(2)
    _worker_state.update(phase="stopped", lastHeartbeat=now())


@asynccontextmanager
async def lifespan(app):
    from .worker_guard import WorkerGuard

    enabled = os.getenv("MEDAUDIT_WORKER", "1") == "1"
    guard = WorkerGuard(DATA / "worker.lock") if enabled else None
    if guard:
        guard.acquire()
    stop = threading.Event()
    t = threading.Thread(target=worker, args=(stop,), daemon=True)
    try:
        init()
        with Session() as s:
            begin_write(s)
            register_configured(s, MODEL, EMBED)
            s.execute(delete(Token).where(Token.expires <= now()))
            # Only the exclusively locked runtime can recover abandoned jobs.
            if enabled:
                for j in s.scalars(select(Job).where(Job.status == "running")):
                    j.status = "queued"
                    j.payload = dict(
                        j.payload, status="queued", progress=0, startedAt=None
                    )
                    d = s.get(Document, j.document_id)
                    d.payload = dict(d.payload, processingState="queued")
            s.commit()
        if enabled:
            from .rag_runs import recover_interrupted, reset_stop

            recover_interrupted()
            reset_stop()
            t.start()
        yield
    finally:
        stop.set()
        if enabled:
            from .rag_runs import shutdown

            shutdown()
        if t.is_alive():
            t.join(5)
        if guard:
            if t.is_alive():
                # Keep the lock until the cooperative worker actually exits.
                def release_after_exit():
                    t.join()
                    guard.close()

                threading.Thread(target=release_after_exit, daemon=True).start()
            else:
                guard.close()


app = FastAPI(title="MedAudit AI", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get("/docs", include_in_schema=False)
@app.get("/redoc", include_in_schema=False)
def offline_docs():
    from .offline_docs import render
    from fastapi.responses import HTMLResponse

    return HTMLResponse(render(app.openapi()))


app.add_middleware(LocalSecurity)


@app.exception_handler(OperationalError)
async def database_unavailable(request, exc):
    from fastapi.responses import JSONResponse

    return JSONResponse(
        status_code=503,
        content={
            "detail": "Database temporarily unavailable or busy; retry after checking system status."
        },
        headers={"Cache-Control": "no-store", "Retry-After": "2"},
    )


@app.get("/api/health")
def health(s=Depends(db)):
    s.execute(select(1))
    return {"status": "healthy", "release": "19"}


@app.get("/api/auth/setup-status")
def setup_status(s=Depends(db)):
    return {"required": not bool(s.scalar(select(func.count()).select_from(User)))}


@app.post("/api/auth/setup")
def setup(a: Account, request: Request, s=Depends(db)):
    # Bootstrap requires operator secret set before starting; unique fixed setup marker prevents race.
    key = "setup:" + str(request.client.host) + "|bootstrap"
    throttle(key)
    expected = os.getenv("MEDAUDIT_SETUP_CODE", "")
    if not expected or not secrets.compare_digest(
        a.department.encode(), expected.encode()
    ):
        throttle(key, failed=True)
        fail(403, "Enter the server setup code in the setup form")
    if s.scalar(select(func.count()).select_from(User)):
        fail(409, "Initial setup already complete")
    throttle(key, clear=True)
    try:
        s.add(Setting(id="bootstrap", payload={"complete": True}))
        s.flush()
        a.department = "Administration"
        u, code = new_user(s, a, "administrator")
        log(s, u, "administrator_created")
        commit(s)
    except IntegrityError:
        s.rollback()
        fail(409, "Initial setup already complete")
    return {"account": pub(u), "recoveryCode": code}


# Local-only throttling; no credential enumeration.
_attempts = {}
_lock = threading.Lock()


def throttle(key, failed=False, clear=False):
    with _lock:
        nowt = time.monotonic()
        for k, (_, t) in list(_attempts.items()):
            if nowt - t > 60:
                _attempts.pop(k, None)
        # One failure bucket per normalized account and a wider bucket for rotating usernames.
        ip_key = "ip:" + key.split("|", 1)[0]
        n, t = _attempts.get(key, (0, nowt))
        ni, ti = _attempts.get(ip_key, (0, nowt))
        if clear:
            _attempts.pop(key, None)
            return
        if n >= 8 or ni >= 40:
            fail(429, "Too many failed attempts; retry in one minute")
        if failed:
            if len(_attempts) >= 4096:
                fail(429, "Authentication temporarily busy; retry in one minute")
            _attempts[key] = (n + 1, t)
            _attempts[ip_key] = (ni + 1, ti)


@app.post("/api/auth/login")
def login(a: Credentials, response: Response, request: Request, s=Depends(db)):
    key = "login:" + str(request.client.host) + "|" + a.email.strip().lower()
    throttle(key)
    u = s.scalar(
        select(User)
        .where(User.email == a.email.strip().lower())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    valid = verify(u.password if u else DUMMY_PASSWORD_HASH, a.password)
    if not u or not u.active or not valid:
        throttle(key, failed=True)
        fail(401, "Invalid credentials or disabled account")
    throttle(key, clear=True)
    s.execute(delete(Token).where(Token.user_id == u.id, Token.expires <= now()))
    old = request.cookies.get("medaudit_session")
    if old:
        s.execute(delete(Token).where(Token.id == hash_token(old)))
    token = secrets.token_urlsafe(48)
    expiry = (
        datetime.datetime.now(datetime.timezone.utc)
        + datetime.timedelta(hours=runtime_settings(s)["sessionHours"])
    ).isoformat()
    s.add(Token(id=hash_token(token), user_id=u.id, expires=expiry))
    log(s, u, "login")
    commit(s)
    response.set_cookie(
        "medaudit_session",
        token,
        httponly=True,
        samesite="strict",
        max_age=runtime_settings(s)["sessionHours"] * 3600,
        path="/",
        secure=os.getenv("COOKIE_SECURE") == "1",
    )
    return pub(u)


@app.get("/api/auth/me")
def me(u=Depends(current)):
    return pub(u)


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, s=Depends(db)):
    token = request.cookies.get("medaudit_session")
    if token:
        row = s.get(Token, hash_token(token))
        u = s.get(User, row.user_id) if row else None
        if u:
            log(s, u, "logout")
        s.execute(delete(Token).where(Token.id == hash_token(token)))
        s.commit()
    response.delete_cookie("medaudit_session", path="/")
    return {"ok": True}


@app.post("/api/auth/reset")
def reset(a: Reset, request: Request, s=Depends(db)):
    key = "reset:" + str(request.client.host) + "|" + a.email.strip().lower()
    throttle(key)
    u = s.scalar(
        select(User)
        .where(User.email == a.email.strip().lower())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    valid = verify(u.recovery if u else DUMMY_PASSWORD_HASH, a.code)
    if not u or not u.active or not valid:
        throttle(key, failed=True)
        fail(400, "Invalid recovery details")
    throttle(key, clear=True)
    code = rotate(s, u, a.password)
    log(s, u, "password_reset")
    commit(s)
    return {"recoveryCode": code}


@app.post("/api/auth/change-password")
def change_password(
    a: ChangePassword, request: Request, u=Depends(current), s=Depends(db)
):
    u = s.scalar(
        select(User)
        .where(User.id == u.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not u.active or not verify(u.password, a.current_password):
        fail(400, "Current password is incorrect")
    token_id = hash_token(request.cookies.get("medaudit_session", ""))
    current_token = s.get(Token, token_id, populate_existing=True)
    if not current_token or current_token.expires <= now():
        fail(401, "Session expired. Sign in again.")
    expiry = current_token.expires
    code = rotate(s, u, a.password)
    s.flush()
    s.add(Token(id=token_id, user_id=u.id, expires=expiry))
    log(s, u, "password_changed")
    commit(s)
    return {"recoveryCode": code}


@app.get("/api/users")
def users(u=Depends(admin), s=Depends(db)):
    return [pub(x) for x in s.scalars(select(User).order_by(User.created))]


@app.post("/api/users")
def create_user(a: Account, u=Depends(admin), s=Depends(db)):
    try:
        v, code = new_user(s, a, "clinical_reviewer")
        log(s, u, "reviewer_registered", payload={"user_id": v.id})
        commit(s)
    except IntegrityError:
        s.rollback()
        fail(409, "Email already registered")
    return {"account": pub(v), "recoveryCode": code}


def target_user(s, id):
    v = s.scalar(
        select(User)
        .where(User.id == id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not v or v.role != "clinical_reviewer":
        fail(404, "Reviewer not found")
    return v


@app.patch("/api/users/{id}")
def edit_user(id: str, a: UserPatch, u=Depends(admin), s=Depends(db)):
    v = target_user(s, id)
    was_active = v.active
    if a.name is not None and not a.name.strip():
        fail(422, "Name is required")
    for k, val in a.model_dump(exclude_none=True).items():
        setattr(v, k, val.strip() if isinstance(val, str) else val)
    if a.active is not None:
        s.execute(delete(Token).where(Token.user_id == id))
    log(s, u, "reviewer_updated", payload={"user_id": id})
    if was_active != v.active:
        log(
            s,
            u,
            "reviewer_enabled" if v.active else "reviewer_disabled",
            payload={"user_id": id},
        )
    commit(s)
    return pub(v)


@app.post("/api/users/{id}/reset")
def admin_reset(id: str, a: Password, u=Depends(admin), s=Depends(db)):
    code = rotate(s, target_user(s, id), a.password)
    log(s, u, "reviewer_password_reset", payload={"user_id": id})
    commit(s)
    return {"recoveryCode": code}


@app.patch("/api/auth/me")
def update_profile(a: ProfilePatch, u=Depends(current), s=Depends(db)):
    if not a.name.strip():
        fail(422, "Name is required")
    u.name = a.name.strip()
    u.department = a.department.strip()
    log(s, u, "profile_updated")
    commit(s)
    return pub(u)


@app.get("/api/auth/sessions")
def sessions(request: Request, u=Depends(current), s=Depends(db)):
    return [
        dict(
            id=hash_token(t.id)[:32],
            expires=t.expires,
            current=t.id == hash_token(request.cookies.get("medaudit_session", "")),
        )
        for t in s.scalars(
            select(Token).where(Token.user_id == u.id, Token.expires > now())
        )
    ]


@app.delete("/api/auth/sessions/others")
def revoke_other_sessions(request: Request, u=Depends(current), s=Depends(db)):
    s.execute(
        delete(Token).where(
            Token.user_id == u.id,
            Token.id != hash_token(request.cookies.get("medaudit_session", "")),
        )
    )
    log(s, u, "sessions_revoked")
    commit(s)
    return {"ok": True}


def docs(s, id):
    return [
        d.payload for d in s.scalars(select(Document).where(Document.case_id == id))
    ]


def findings(s, id):
    return [
        f.payload
        for f in s.scalars(select(Finding).where(Finding.case_id == id))
        if not f.payload.get("retired")
    ]


def active_docs(s, id):
    return [d for d in docs(s, id) if d["processingState"] == "indexed"]


def case_pub(
    s, c, document_count=None, case_findings=None, owner_name=None, case_docs=None
):
    f = findings(s, c.id) if case_findings is None else case_findings
    if case_docs is None:
        case_docs = docs(s, c.id)
    if document_count is None:
        document_count = len(case_docs)
    meta = summarize(case_docs)
    return dict(
        id=c.id,
        caseCode=c.code,
        patientPseudonym=c.label,
        **meta,
        status=c.status,
        ownerName=s.get(User, c.owner).name if owner_name is None else owner_name,
        discrepancyCount=len(f),
        resolvedCount=sum(
            x["reviewStatus"] in ("expected_change", "not_applicable") for x in f
        ),
        documentsCount=document_count,
    )


def batch_cases(s, cs, owner_name, include_docs=False):
    ids = [c.id for c in cs]
    fmap = {i: [] for i in ids}
    dmap = {i: [] for i in ids}
    counts = {}
    if ids:
        for cid, payload in s.execute(
            select(Finding.case_id, Finding.payload).where(Finding.case_id.in_(ids))
        ):
            if not payload.get("retired"):
                fmap[cid].append(payload)
        for cid, payload in s.execute(
            select(Document.case_id, Document.payload).where(Document.case_id.in_(ids))
        ):
            dmap[cid].append(payload)
        counts = {i: len(v) for i, v in dmap.items()}
    return (
        [
            case_pub(s, c, counts.get(c.id, 0), fmap[c.id], owner_name, dmap[c.id])
            for c in cs
        ],
        dmap,
        fmap,
    )


@app.get("/api/cases")
def cases(u=Depends(reviewer), s=Depends(db)):
    cs = list(
        s.scalars(select(Case).where(Case.owner == u.id, Case.status != "discarded"))
    )
    return batch_cases(s, cs, u.name)[0]


@app.post("/api/cases")
def create_case(a: CaseInput, u=Depends(reviewer), s=Depends(db)):
    if not a.code.strip() or not a.label.strip():
        fail(422, "Required fields")
    c = Case(owner=u.id, code=a.code.strip(), label=a.label.strip())
    s.add(c)
    try:
        s.flush()
    except IntegrityError:
        s.rollback()
        fail(409, "Case code already exists for this reviewer")
    log(s, u, "case_created", c.id)
    commit(s)
    return case_pub(s, c)


@app.patch("/api/cases/{id}")
def edit_case(id: str, a: CaseInput, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id, True)
    if not a.code.strip() or not a.label.strip():
        fail(422, "Required fields")
    c.code = a.code.strip()
    c.label = a.label.strip()
    log(s, u, "case_edited", id)
    commit(s)
    return case_pub(s, c)


@app.get("/api/cases/{id}")
def get_case(id: str, u=Depends(reviewer), s=Depends(db)):
    return case_pub(s, scoped(s, u, id))


@app.delete("/api/cases/{id}")
def discard_case(id: str, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id, True)
    if c.status != "new" or docs(s, id):
        fail(409, "Only empty draft cases may be discarded; archive reviewed cases")
    c.status = "discarded"
    log(s, u, "case_discarded", id)
    commit(s)
    return {"ok": True}


@app.get("/api/admin/cases")
def admin_cases(u=Depends(admin), s=Depends(db)):
    return [
        dict(id=i, code=code, status=status, ownerId=owner, ownerName=name)
        for i, code, status, owner, name in s.execute(
            select(Case.id, Case.code, Case.status, Case.owner, User.name)
            .join(User, User.id == Case.owner)
            .where(Case.status != "discarded")
            .order_by(Case.created.desc())
        )
    ]


@app.patch("/api/admin/cases/{id}/assignment")
def assign_case(id: str, a: Assignment, u=Depends(admin), s=Depends(db)):
    v = target_user(s, a.reviewer_id)
    c = s.scalar(
        select(Case)
        .where(Case.id == id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not c or c.status == "discarded":
        fail(404, "Case not found")
    if not v.active:
        fail(409, "Reviewer is disabled")
    if c.owner == v.id:
        return {"ok": True}
    if s.scalar(select(Case.id).where(Case.owner == v.id, Case.code == c.code)):
        fail(409, "Target reviewer already has this case code")
    old = c.owner
    c.owner = v.id
    log(s, u, "case_reassigned", id, {"previous_owner": old, "new_owner": v.id})
    commit(s)
    return {"ok": True}


@app.post("/api/cases/{id}/archive")
def archive(id: str, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id, True, allow_closed=True)
    if c.status == "archived":
        fail(409, "Already archived")
    if c.status != "completed":
        fail(409, "Finalize case before archiving")
    c.status = "archived"
    log(s, u, "case_archived", id)
    commit(s)
    return {"ok": True}


@app.post("/api/cases/{id}/reopen")
def reopen(id: str, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id, True, allow_closed=True)
    if c.status not in ("completed", "archived"):
        fail(409, "Only completed or archived cases can be reopened")
    c.status = "in_review"
    log(s, u, "case_reopened", id)
    commit(s)
    return case_pub(s, c)


def report_ready(s, id):
    ds = [d for d in docs(s, id) if d["processingState"] != "rejected"]
    if not ds:
        fail(409, "Upload documents first")
    if any(d["processingState"] != "indexed" for d in ds):
        fail(409, "All documents must finish processing")
    if any(
        j.status not in ("completed", "cancelled")
        for j in s.scalars(select(Job).where(Job.case_id == id))
    ):
        fail(409, "Resolve outstanding processing jobs")
    return ds


@app.post("/api/cases/{id}/finalize")
def finalize(id: str, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id, True)
    ds = report_ready(s, id)
    if not {"admission_note", "medication_list", "discharge_summary"}.issubset(
        {d["type"] for d in ds}
    ):
        fail(409, "All three document types are required to finalize")
    if any(d.get("ocrPages") and not d.get("ocrReview") for d in ds):
        fail(409, "Verify OCR text against original scans before finalizing")
    if any(
        f["reviewStatus"] not in ("expected_change", "not_applicable")
        for f in findings(s, id)
    ):
        fail(409, "Resolve every outstanding finding before finalizing")
    c.status = "completed"
    version = (
        s.scalar(select(func.max(Report.version)).where(Report.case_id == id)) or 0
    ) + 1
    raw = render_report(s, c, u, version)
    s.add(
        Report(
            case_id=id,
            version=version,
            creator=u.name,
            content=raw,
            checksum=hashlib.sha256(raw).hexdigest(),
        )
    )
    log(s, u, "case_finalized", id, {"version": version})
    commit(s)
    return case_pub(s, c)


@app.get("/api/cases/{id}/intelligence")
def case_intelligence(id: str, u=Depends(reviewer), s=Depends(db)):
    from .case_intelligence import build_overview

    scoped(s, u, id)
    return build_overview(active_docs(s, id))


# Supplemental checks are versioned separately from immutable clinical rules.
from .knowledge_rules import (
    RuleSet,
    default_rules,
    graph as knowledge_graph,
    evaluate as evaluate_rules,
)


def audit_rule_config(s, lock=False):
    row = (
        s.scalar(select(Setting).where(Setting.id == "audit_rules").with_for_update())
        if lock
        else s.get(Setting, "audit_rules")
    )
    return (
        RuleSet.model_validate(row.payload)
        if row
        else RuleSet(revision=0, rules=default_rules())
    )


@app.get("/api/admin/audit-rules")
def get_audit_rules(u=Depends(admin), s=Depends(db)):
    return audit_rule_config(s)


@app.put("/api/admin/audit-rules")
def update_audit_rules(a: RuleSet, u=Depends(admin), s=Depends(db)):
    current = audit_rule_config(s, True)
    if a.revision != current.revision:
        fail(409, "Rule configuration changed; refresh before saving")
    new = RuleSet(revision=current.revision + 1, rules=a.rules)
    row = s.get(Setting, "audit_rules")
    if row:
        row.payload = new.model_dump()
    else:
        s.add(Setting(id="audit_rules", payload=new.model_dump()))
    log(
        s,
        u,
        "audit_rules_updated",
        payload={
            "rule_revision": new.revision,
            "rule_count": len(new.rules),
            "previous_rules": current.model_dump(),
            "new_rules": new.model_dump(),
        },
    )
    commit(s)
    return new


@app.get("/api/cases/{id}/knowledge-graph")
def get_knowledge_graph(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return knowledge_graph(docs(s, id))


@app.get("/api/cases/{id}/rule-checks")
def get_rule_checks(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return evaluate_rules(docs(s, id), audit_rule_config(s))


class OCRReview(BaseModel):
    confirmed: bool
    notes: str = Field(min_length=1, max_length=1000)


@app.post("/api/documents/{id}/ocr-review")
def confirm_ocr(id: str, a: OCRReview, u=Depends(reviewer), s=Depends(db)):
    d = s.get(Document, id)
    if not d:
        fail(404, "Document not found")
    scoped(s, u, d.case_id, True)
    d = s.get(Document, id, populate_existing=True)
    if d.payload.get("processingState") != "indexed" or not d.payload.get("ocrPages"):
        fail(409, "An active OCR document is required")
    if d.payload.get("ocrReview"):
        fail(409, "OCR review already recorded")
    if not a.confirmed or not a.notes.strip():
        fail(
            422,
            "Confirm that all OCR text was compared with the original and provide notes",
        )
    d.payload = dict(
        d.payload,
        ocrReview=dict(
            reviewer=u.name, reviewerId=u.id, reviewedAt=now(), notes=a.notes.strip()
        ),
    )
    log(s, u, "ocr_verified", d.case_id, {"document_id": id})
    commit(s)
    return d.payload


@app.get("/api/cases/{id}/documents")
def get_docs(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return docs(s, id)


@app.post("/api/cases/{id}/documents")
def upload(
    id: str,
    file: UploadFile = File(...),
    type: str = Form(...),
    replaces: str | None = Form(None),
    u=Depends(reviewer),
    s=Depends(db),
):
    c = scoped(s, u, id, True)
    if type not in ("admission_note", "medication_list", "discharge_summary"):
        fail(422, "Unsupported document category")
    parent = None
    if replaces:
        parent = s.get(Document, replaces)
        if not parent or parent.case_id != id:
            fail(404, "Previous document not found")
        if (
            parent.payload.get("supersededByDocumentId")
            or parent.payload["processingState"] not in ("indexed", "rejected")
            or parent.payload["type"] != type
        ):
            fail(
                409,
                "Replacement must use an indexed or withdrawn document of the same category",
            )
        if any(
            d.get("replacesDocumentId") == replaces
            and d["processingState"] != "rejected"
            for d in docs(s, id)
        ):
            fail(409, "Previous document already has an active replacement")

    limit = runtime_settings(s)["uploadLimitMB"] * 1024 * 1024
    b = file.file.read(limit + 1)
    name = Path((file.filename or "").replace("\\", "/")).name[:255]
    ext = Path(name).suffix.lower()
    # Windows/browser MIME metadata can be empty or generic; validate actual bytes below.
    content_type = (
        (file.content_type or "application/octet-stream")
        .split(";", 1)[0]
        .strip()
        .lower()
    )
    if not b:
        fail(422, "Empty file")
    if len(b) > limit:
        fail(413, f"Maximum {limit // (1024 * 1024)} MB")
    if (
        ext == ".pdf"
        and b.startswith(b"%PDF-")
        and content_type
        in ("application/pdf", "application/octet-stream", "application/x-pdf")
    ):
        mime = "application/pdf"
    elif ext == ".txt" and content_type in ("text/plain", "application/octet-stream"):
        try:
            text = b.decode("utf-8-sig")
            if not text.strip() or "\x00" in text:
                raise ValueError("Invalid text")
        except Exception:
            fail(422, "Invalid UTF-8 text")
        mime = "text/plain"
    elif (
        ext == ".png"
        and b.startswith(b"\x89PNG\r\n\x1a\n")
        and content_type in ("image/png", "application/octet-stream", "image/x-png")
    ):
        mime = "image/png"
    elif (
        ext in (".jpg", ".jpeg")
        and b.startswith(b"\xff\xd8\xff")
        and content_type
        in ("image/jpeg", "application/octet-stream", "image/pjpeg", "image/jpg")
    ):
        mime = "image/jpeg"
    else:
        fail(422, "Only valid PDF/TXT/PNG/JPEG files accepted")
    checksum = hashlib.sha256(b).hexdigest()
    duplicates = list(
        s.scalars(
            select(Document).where(
                Document.case_id == id, Document.checksum == checksum
            )
        )
    )
    if duplicates and (
        not parent
        or any(d.payload["processingState"] != "rejected" for d in duplicates)
    ):
        fail(
            409,
            "Duplicate document: active content already exists or select a withdrawn version of the correct category to recover historical content",
        )
    did = uid()
    d = Document(
        id=did,
        case_id=id,
        checksum=checksum,
        filename=name,
        mime=mime,
        original=b,
        payload=dict(
            id=did,
            caseId=id,
            title=name,
            type=type,
            sha256=checksum,
            pageCount=0,
            processingState="queued",
            uploadedAt=now(),
            version=(parent.payload.get("version", 1) + 1 if parent else 1),
            replacesDocumentId=replaces,
            content="",
            spans=[],
            facts=[],
        ),
    )
    s.add(d)
    s.flush()
    jid = uid()
    c.status = "in_review"
    s.add(
        Job(
            id=jid,
            case_id=id,
            document_id=did,
            payload=dict(
                id=jid,
                caseId=id,
                caseCode=c.code,
                taskName="Extract and compare " + name,
                status="queued",
                progress=0,
                createdAt=now(),
                startedAt=None,
                workerId="local-worker",
            ),
        )
    )
    log(
        s,
        u,
        "document_uploaded",
        id,
        {
            "document_id": did,
            "replaces_document_id": replaces,
            "reused_withdrawn_ids": [d.id for d in duplicates],
        },
    )
    commit(s)
    return d.payload


class Rejection(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)


@app.post("/api/documents/{id}/reject")
def reject_document(id: str, a: Rejection, u=Depends(reviewer), s=Depends(db)):
    d = s.get(Document, id)
    if not d:
        fail(404, "Document not found")
    scoped(s, u, d.case_id, True)
    s.refresh(d)
    if d.payload["processingState"] != "failed" or not a.reason.strip():
        fail(409, "Only failed documents may be excluded with a reason")
    js = list(s.scalars(select(Job).where(Job.document_id == id).with_for_update()))
    if not js or any(j.status != "failed" for j in js):
        fail(409, "Document has active processing jobs")
    for j in js:
        j.status = "cancelled"
        j.payload = dict(j.payload, status="cancelled", completedAt=now())
    d.payload = dict(
        d.payload, processingState="rejected", rejectionReason=a.reason.strip()
    )
    log(
        s,
        u,
        "failed_document_excluded",
        d.case_id,
        {"document_id": id, "reason": a.reason.strip()},
    )
    commit(s)
    return d.payload


def retire_document_findings(s, d, reason, u):
    for f in s.scalars(select(Finding).where(Finding.case_id == d.case_id)):
        if not f.payload.get("retired") and d.id in (
            f.payload["admissionEvidence"]["documentId"],
            f.payload["dischargeEvidence"]["documentId"],
        ):
            f.payload = dict(
                f.payload, retired=True, retiredAt=now(), retiredReason=reason
            )
            log(
                s,
                u,
                "finding_retired",
                d.case_id,
                {"findingId": f.id, "document_id": d.id},
            )


@app.post("/api/documents/{id}/withdraw")
def withdraw_document(id: str, a: Rejection, u=Depends(reviewer), s=Depends(db)):
    d = s.get(Document, id)
    if not d:
        fail(404, "Document not found")
    scoped(s, u, d.case_id, True)
    s.refresh(d)
    if not a.reason.strip():
        fail(422, "Reason is required")
    if d.payload["processingState"] not in ("indexed", "queued"):
        fail(
            409,
            "Only indexed or queued documents can be withdrawn; use exclude for failed files",
        )
    js = list(
        s.scalars(
            select(Job)
            .where(Job.document_id == id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    if any(j.status == "running" for j in js):
        fail(409, "Wait for current processing to finish")
    for j in js:
        if j.status == "queued":
            j.status = "cancelled"
            j.payload = dict(j.payload, status="cancelled", completedAt=now())
    d.payload = dict(
        d.payload,
        processingState="rejected",
        rejectionReason=a.reason.strip(),
        semanticIndexReady=False,
    )
    retire_document_findings(s, d, a.reason.strip(), u)
    log(
        s,
        u,
        "document_withdrawn",
        d.case_id,
        {"document_id": id, "reason": a.reason.strip()},
    )
    commit(s)
    return d.payload


@app.get("/api/cases/{id}/findings/history")
def finding_history(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return [f.payload for f in s.scalars(select(Finding).where(Finding.case_id == id))]


@app.get("/api/documents/{id}/original")
def original(id: str, u=Depends(reviewer), s=Depends(db)):
    d = s.get(Document, id)
    if not d:
        fail(404, "Document not found")
    scoped(s, u, d.case_id)
    raw = d.original
    if hashlib.sha256(raw).hexdigest() != d.checksum:
        fail(409, "Original document integrity check failed")
    return Response(
        raw,
        media_type=d.mime,
        headers={"Content-Disposition": "inline", "Content-Security-Policy": "sandbox"},
    )


@app.get("/api/cases/{id}/findings")
def get_findings(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return findings(s, id)


@app.patch("/api/findings/{id}/review")
def review(id: str, a: Review, u=Depends(reviewer), s=Depends(db)):
    f = s.get(Finding, id)
    if not f:
        fail(404, "Finding not found")
    c = scoped(s, u, f.case_id, True)
    s.refresh(f)
    if f.payload.get("retired"):
        fail(409, "Finding is retired; historical decisions cannot be changed")
    if a.status not in ("expected_change", "requires_clarification", "not_applicable"):
        fail(422, "Invalid decision")
    old = f.payload["reviewStatus"]
    if old == a.status and f.payload.get("reviewerNotes", "") == a.notes:
        return f.payload
    f.payload = dict(
        f.payload,
        reviewStatus=a.status,
        reviewerNotes=a.notes,
        reviewedBy=u.name,
        reviewedAt=now(),
    )
    log(
        s,
        u,
        "status_change",
        c.id,
        dict(findingId=id, previousStatus=old, newStatus=a.status, comment=a.notes),
    )
    s.flush()
    c.status = "in_review"
    commit(s)
    return f.payload


@app.get("/api/cases/{id}/jobs")
def case_jobs(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return [
        dict(j.payload, documentId=j.document_id)
        for j in s.scalars(select(Job).where(Job.case_id == id))
    ]


@app.get("/api/admin/jobs")
def jobs(u=Depends(admin), s=Depends(db)):
    return [dict(j.payload, documentId=j.document_id) for j in s.scalars(select(Job))]


@app.post("/api/jobs/{id}/retry")
def retry(id: str, u=Depends(current), s=Depends(db)):
    j = s.get(Job, id)
    if not j:
        fail(404, "Job not found")
    if u.role != "administrator":
        scoped(s, u, j.case_id, True)
    else:
        s.scalar(select(Case).where(Case.id == j.case_id).with_for_update())
    j = s.scalar(
        select(Job)
        .where(Job.id == id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if j.status != "failed" or s.get(Case, j.case_id).status in (
        "archived",
        "completed",
    ):
        fail(409, "Only failed jobs in active cases can be retried")
    j.status = "queued"
    j.payload = dict(
        j.payload,
        status="queued",
        progress=0,
        errorMessage=None,
        completedAt=None,
        startedAt=None,
    )
    d = s.get(Document, j.document_id)
    d.payload = dict(d.payload, processingState="queued")
    log(s, u, "job_retried", j.case_id)
    commit(s)
    return {"ok": True}


@app.post("/api/jobs/{id}/cancel")
def cancel_job(id: str, a: Rejection, u=Depends(current), s=Depends(db)):
    j = s.get(Job, id)
    if not j:
        fail(404, "Job not found")
    if u.role != "administrator":
        scoped(s, u, j.case_id, True)
    else:
        s.scalar(
            select(Case)
            .where(Case.id == j.case_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    j = s.scalar(
        select(Job)
        .where(Job.id == id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not a.reason.strip():
        fail(422, "Reason is required")
    if j.status not in ("queued", "running") or s.get(Case, j.case_id).status in (
        "completed",
        "archived",
        "discarded",
    ):
        fail(409, "Only queued or running jobs in active cases can be cancelled")
    j.status = "cancelled"
    j.payload = dict(
        j.payload,
        status="cancelled",
        completedAt=now(),
        errorMessage=None,
        cancellationReason=a.reason.strip(),
    )
    d = s.get(Document, j.document_id)
    d.payload = dict(
        d.payload, processingState="rejected", rejectionReason=a.reason.strip()
    )
    log(
        s,
        u,
        "job_cancelled",
        j.case_id,
        {"document_id": d.id, "reason": a.reason.strip()},
    )
    commit(s)
    return {"ok": True}


# Active AI requests are bounded, scoped to the requesting reviewer and case.
_ai_lock = threading.Lock()
_ai_active = {}
_ai_slots = threading.BoundedSemaphore(2)


def run_ai(id, a, request, u, s, kind):
    scoped(s, u, id)
    if not a.query.strip():
        fail(422, "Question required" if kind == "ask" else "Search query required")
    owner = u.id
    rid = a.requestId or uid()
    key = (owner, id, rid)
    stop = threading.Event()
    with _ai_lock:
        if key in _ai_active:
            fail(409, "Request already active")
        if not _ai_slots.acquire(blocking=False):
            fail(429, "Local AI is busy; retry shortly")
        _ai_active[key] = stop
    try:
        snapshot = active_docs(s, id)
        revision = evidence_revision(snapshot)
        s.rollback()
        budget = Budget(stop=stop)
        if kind == "ask":
            result = answer(snapshot, a.query, budget)
        else:
            r, mode = retrieve(snapshot, a.query, budget)
            result = {"results": r, "mode": mode}
        if stop.is_set():
            raise Cancelled()
        # Reauthorize after inference: case transfer, disabled account, expired session,
        # or document withdrawal must not leak stale results or append a stale answer.
        s.expire_all()
        begin_write(s)
        fresh = authenticated_user(request, s, True)
        scoped(s, fresh, id)
        s.scalar(
            select(Case)
            .where(Case.id == id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        scoped(s, fresh, id)
        if evidence_revision(active_docs(s, id)) != revision:
            fail(409, "Case evidence changed; retry the request")
        with _ai_lock:
            if stop.is_set():
                raise Cancelled()
            if kind == "ask":
                log(s, fresh, "grounded_answer", id, result)
                commit(s)
            _ai_active.pop(key, None)
        return result
    except Cancelled:
        fail(409, "Local AI request cancelled")
    finally:
        with _ai_lock:
            if _ai_active.get(key) is stop:
                _ai_active.pop(key, None)
            _ai_slots.release()


# Agent audit snapshots are persisted in the existing event store, without altering clinical records.
class AgentQuery(BaseModel):
    query: str = Field(default="Patient drug allergies", min_length=1, max_length=300)


_agent_slot = threading.BoundedSemaphore(1)


@app.get("/api/cases/{id}/agent-audit")
def agent_audit_history(id: str, u=Depends(reviewer), s=Depends(db)):
    from .agent_audit import revision

    scoped(s, u, id)
    event = s.scalar(
        select(Event)
        .where(Event.case_id == id, Event.action == "agent_audit_completed")
        .order_by(Event.created.desc(), Event.id.desc())
        .limit(1)
    )
    if not event:
        return {"latest": None}
    result = event.payload["result"]
    return {
        "latest": result,
        "stale": result["revision"] != revision(docs(s, id), findings(s, id)),
    }


@app.post("/api/cases/{id}/agent-audit/run")
def agent_audit_run(
    id: str, a: AgentQuery, request: Request, u=Depends(reviewer), s=Depends(db)
):
    from .agent_audit import revision, run

    scoped(s, u, id)
    if not a.query.strip():
        fail(422, "Evidence question required")
    if not _agent_slot.acquire(blocking=False):
        fail(429, "An agent audit is already running locally")
    if not _ai_slots.acquire(blocking=False):
        _agent_slot.release()
        fail(429, "Local AI is busy; retry shortly")
    try:
        ds = docs(s, id)
        fs = findings(s, id)
        if not any(d.get("processingState") == "indexed" for d in ds):
            fail(409, "Upload and index documents before running agents")
        rev = revision(ds, fs)
        s.rollback()
        try:
            result = run(id, ds, fs, a.query.strip())
        except (ValueError, KeyError, TypeError):
            fail(
                409,
                "Agent audit could not validate the case evidence. Inspect source documents and findings.",
            )
        s.expire_all()
        begin_write(s)
        fresh = authenticated_user(request, s, True)
        scoped(s, fresh, id, True, allow_closed=True)
        if rev != revision(docs(s, id), findings(s, id)):
            fail(409, "Case evidence or review decisions changed; rerun the agents")
        result.update(revision=rev, runId=uid(), createdAt=now(), reviewer=fresh.name)
        log(
            s,
            fresh,
            "agent_audit_completed",
            id,
            {
                "run_id": result["runId"],
                "agent_status": "attention" if result["blockers"] else "completed",
                "result": result,
            },
        )
        commit(s)
        return {"latest": result, "stale": False}
    finally:
        _ai_slots.release()
        _agent_slot.release()


@app.post("/api/cases/{id}/search")
def search(id: str, a: Query, request: Request, u=Depends(reviewer), s=Depends(db)):
    return run_ai(id, a, request, u, s, "search")


@app.post("/api/cases/{id}/ask")
def ask(id: str, a: Query, request: Request, u=Depends(reviewer), s=Depends(db)):
    return run_ai(id, a, request, u, s, "ask")


@app.post("/api/cases/{id}/ai/{request_id}/cancel")
def cancel_ai(id: str, request_id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    with _ai_lock:
        stop = _ai_active.get((u.id, id, request_id))
        if not stop:
            fail(404, "AI request is no longer active")
        stop.set()
    return {"cancelRequested": True}


@app.get("/api/cases/{id}/ai/status")
def case_ai_status(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    ds = active_docs(s, id)
    probe = latest_probe(s)
    s.rollback()
    try:
        inventory = model_inventory()
    except Exception:
        inventory = {}

    def available(tag):
        return tag in inventory or (":" not in tag and tag + ":latest" in inventory)

    return {
        "model": MODEL,
        "embeddingModel": EMBED,
        "modelAvailable": available(MODEL),
        "embeddingAvailable": available(EMBED),
        "llmVerified": available(MODEL) and probe.get("llm", False),
        "embeddingVerified": available(EMBED) and probe.get("embedding", False),
        "activeDocuments": len(ds),
        "semanticIndexReady": None,
        "mode": "Local only; keyword fallback if semantic retrieval unavailable",
    }


@app.get("/api/cases/{id}/answers")
def answers(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return [
        e.payload
        for e in s.scalars(
            select(Event)
            .where(Event.case_id == id, Event.action == "grounded_answer")
            .order_by(Event.created.desc())
            .limit(100)
        )
    ]


@app.delete("/api/auth/sessions/{session_id}")
def revoke_session(
    session_id: str, request: Request, u=Depends(current), s=Depends(db)
):
    token_id = hash_token(request.cookies.get("medaudit_session", ""))
    target = next(
        (
            t
            for t in s.scalars(
                select(Token).where(Token.user_id == u.id, Token.expires > now())
            )
            if secrets.compare_digest(hash_token(t.id)[:32], session_id)
        ),
        None,
    )
    if not target:
        fail(404, "Session not found")
    if target.id == token_id:
        fail(409, "Use logout for the current session")
    s.delete(target)
    log(s, u, "session_revoked")
    commit(s)
    return {"ok": True}


@app.get("/api/admin/queue-control")
def queue_control(u=Depends(admin), s=Depends(db)):
    row = s.get(Setting, "queue_control")
    return {"paused": bool(row and row.payload.get("paused"))}


class QueueControl(BaseModel):
    paused: bool


@app.patch("/api/admin/queue-control")
def set_queue_control(a: QueueControl, u=Depends(admin), s=Depends(db)):
    s.merge(Setting(id="queue_control", payload=a.model_dump()))
    log(s, u, "queue_paused" if a.paused else "queue_resumed")
    commit(s)
    return a.model_dump()


# Role-scoped aggregate metrics and local notification inbox.
from .operations_insights import (
    analytics as operations_analytics,
    inbox as operations_inbox,
    mark_read as inbox_mark_read,
)


@app.get("/api/operations/analytics")
def analytics_view(
    days: int = QueryParam(30, ge=7, le=90), u=Depends(current), s=Depends(db)
):
    return operations_analytics(s, u, days)


@app.get("/api/operations/notifications")
def notification_view(u=Depends(current), s=Depends(db)):
    return operations_inbox(s, u)


class ReadNotifications(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=50)


@app.post("/api/operations/notifications/read")
def notification_read(a: ReadNotifications, u=Depends(current), s=Depends(db)):
    try:
        inbox_mark_read(s, u, a.ids)
    except ValueError as e:
        fail(409, str(e))
    commit(s)
    return operations_inbox(s, u)


@app.get("/api/state")
def state(u=Depends(current), s=Depends(db)):
    cs = (
        list(
            s.scalars(
                select(Case).where(Case.owner == u.id, Case.status != "discarded")
            )
        )
        if u.role == "clinical_reviewer"
        else []
    )
    ids = [c.id for c in cs]
    js = list(s.scalars(select(Job).where(Job.case_id.in_(ids)))) if ids else []
    events = (
        list(
            s.scalars(
                select(Event)
                .where(Event.case_id.in_(ids), Event.action == "status_change")
                .order_by(Event.created.desc())
            )
        )
        if ids
        else []
    )
    public, dmap, fmap = batch_cases(s, cs, u.name, include_docs=True)
    return dict(
        uploadLimitMB=runtime_settings(s)["uploadLimitMB"],
        cases=public,
        documents=dmap,
        findings=fmap,
        jobs=[dict(j.payload, documentId=j.document_id) for j in js]
        if u.role == "clinical_reviewer"
        else jobs(u, s),
        reviewEvents=[
            dict(
                e.payload,
                id=e.id,
                caseId=e.case_id,
                userName=e.actor,
                action=e.action,
                timestamp=e.created,
            )
            for e in events
        ],
    )


@app.get("/api/admin/audit")
def audit(u=Depends(admin), s=Depends(db)):
    return [
        dict(
            id=e.id,
            timestamp=e.created,
            userName=e.actor,
            action=e.action,
            caseId=e.case_id,
            details={
                k: v
                for k, v in e.payload.items()
                if k
                in (
                    "user_id",
                    "document_id",
                    "findingId",
                    "previousStatus",
                    "newStatus",
                    "version",
                    "previous_owner",
                    "new_owner",
                    "filename",
                    "replaces_document_id",
                    "uploadLimitMB",
                    "sessionHours",
                )
            },
        )
        for e in s.scalars(select(Event).order_by(Event.created.desc()).limit(1000))
    ]


def latest_probe(s):
    for e in s.scalars(
        select(Event)
        .where(Event.action == "model_probe_completed")
        .order_by(Event.created.desc())
        .limit(20)
    ):
        r = e.payload.get("result", {})
        if r.get("model") == MODEL and r.get("embeddingModel") == EMBED:
            checks = {c["name"]: c["passed"] for c in r.get("checks", [])}
            return {
                "llm": checks.get("LLM inference", False),
                "embedding": checks.get("Embedding inference", False),
                "timestamp": r.get("timestamp"),
            }
    return {}


@app.get("/api/admin/status")
def status(u=Depends(admin), s=Depends(db)):
    s.rollback()
    tags = model_status()
    cs = list(s.scalars(select(Case.status).where(Case.status != "discarded")))
    ds = list(s.scalars(select(Document.payload)))
    fs = list(s.scalars(select(Finding.payload)))
    active = [f for f in fs if not f.get("retired")]
    users = list(s.execute(select(User.role, User.active)))
    review_rows = list(
        s.scalars(
            select(Event)
            .where(Event.action == "status_change")
            .order_by(Event.created.desc())
            .limit(4)
        )
    )
    return dict(
        database="healthy",
        ollama="available" if tags else "unavailable or no models",
        models=tags,
        configuredModel=MODEL,
        embeddingModel=EMBED,
        probe=latest_probe(s),
        queued=s.scalar(
            select(func.count()).select_from(Job).where(Job.status == "queued")
        ),
        storage=str(DATA.name),
        disk=dict(zip(("total", "used", "free"), shutil.disk_usage(DATA))),
        workerEnabled=os.getenv("MEDAUDIT_WORKER", "1") == "1",
        counts=dict(
            cases=len(cs),
            documents=sum(d["processingState"] == "indexed" for d in ds),
            findings=len(active),
            pending=sum(
                f["reviewStatus"] in ("unreviewed", "requires_clarification")
                for f in active
            ),
            users=len(users),
            reviewers=sum(
                role == "clinical_reviewer" and enabled for role, enabled in users
            ),
            completed=cs.count("completed") + cs.count("archived"),
            historicalFindings=len(fs),
            withdrawn=sum(d["processingState"] == "rejected" for d in ds),
            reports=s.scalar(select(func.count()).select_from(Report)),
            reviewDecisions=s.scalar(
                select(func.count())
                .select_from(Event)
                .where(Event.action == "status_change")
            ),
        ),
        recentReviews=[
            dict(
                id=e.id,
                actor=e.actor,
                action=e.payload.get("newStatus"),
                timestamp=e.created,
            )
            for e in review_rows
        ],
    )


@app.get("/api/admin/models")
def models(u=Depends(admin), s=Depends(db)):
    tags = model_status()
    return [
        dict(
            m.payload,
            available=m.payload["tag"] in tags
            or (":" not in m.payload["tag"] and m.payload["tag"] + ":latest" in tags),
        )
        for m in s.scalars(select(ModelRegistry))
    ]


@app.get("/api/admin/evaluation")
def evaluation(u=Depends(admin), s=Depends(db)):
    return {
        "results": s.get(Setting, "evaluation").payload
        if s.get(Setting, "evaluation")
        else None
    }


# Filtered, paginated metadata-only audit access.
_AUDIT_FIELDS = {
    "actor_id",
    "user_id",
    "document_id",
    "findingId",
    "previousStatus",
    "newStatus",
    "version",
    "previous_owner",
    "new_owner",
    "filename",
    "replaces_document_id",
    "uploadLimitMB",
    "sessionHours",
    "reused_withdrawn_ids",
    "replacement_document_id",
    "run_id",
    "evaluation_status",
    "agent_status",
    "rule_revision",
    "rule_count",
}


def audit_row(e, case_codes=None):
    return dict(
        caseCode=(case_codes or {}).get(e.case_id),
        id=e.id,
        timestamp=e.created,
        userName=e.actor,
        action=e.action,
        caseId=e.case_id,
        details={k: v for k, v in e.payload.items() if k in _AUDIT_FIELDS},
    )


def audit_statement(action="", actor="", start="", end=""):
    stmt = select(Event)
    for value in (start, end):
        if value:
            try:
                parsed = datetime.date.fromisoformat(value)
                if parsed.isoformat() != value or parsed.year == 9999:
                    raise ValueError()
            except ValueError:
                fail(422, "Use YYYY-MM-DD date filters")
    if start and end and start > end:
        fail(422, "Start date must not follow end date")
    if action:
        stmt = stmt.where(Event.action == action)
    if actor:
        stmt = stmt.where(
            func.lower(Event.actor).contains(actor.lower(), autoescape=True)
        )
    if start:
        stmt = stmt.where(Event.created >= start)
    if end:
        stmt = stmt.where(
            Event.created
            < (
                datetime.date.fromisoformat(end) + datetime.timedelta(days=1)
            ).isoformat()
        )
    return stmt


@app.get("/api/admin/audit/events")
def audit_events(
    action: str = "",
    actor: str = "",
    start: str = "",
    end: str = "",
    page: int = QueryParam(1, ge=1, le=100000),
    size: int = QueryParam(25, ge=1, le=100),
    u=Depends(admin),
    s=Depends(db),
):
    stmt = audit_statement(action, actor, start, end)
    total = s.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = list(
        s.scalars(
            stmt.order_by(Event.created.desc(), Event.id.desc())
            .offset((page - 1) * size)
            .limit(size)
        )
    )
    codes = dict(
        s.execute(
            select(Case.id, Case.code).where(
                Case.id.in_([e.case_id for e in rows if e.case_id])
            )
        ).all()
    )
    return dict(
        items=[audit_row(e, codes) for e in rows],
        total=total,
        page=page,
        size=size,
        actions=list(s.scalars(select(Event.action).distinct().order_by(Event.action))),
    )


@app.get("/api/admin/audit/export")
def audit_export(
    action: str = "",
    actor: str = "",
    start: str = "",
    end: str = "",
    u=Depends(admin),
    s=Depends(db),
):
    import csv

    stmt = audit_statement(action, actor, start, end)
    total = s.scalar(select(func.count()).select_from(stmt.subquery()))
    if total > 10000:
        fail(422, "Narrow your filters to at most 10,000 events per export")
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Timestamp", "Actor", "Action", "Case ID", "Event ID", "Details"])

    def safe(v):
        v = str(v or "")
        return (
            "'" + v
            if v.lstrip().startswith(("=", "+", "-", "@"))
            or v.startswith(("\t", "\r", "\n"))
            else v
        )

    for e in s.scalars(stmt.order_by(Event.created.desc(), Event.id.desc())):
        row = audit_row(e)
        w.writerow(
            [
                safe(v)
                for v in [
                    e.created,
                    e.actor,
                    e.action,
                    e.case_id,
                    e.id,
                    json.dumps(row["details"]),
                ]
            ]
        )
    log(s, u, "audit_exported")
    commit(s)
    return Response(
        content=out.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="medaudit-audit.csv"'},
    )


@app.get("/api/admin/users/{id}/activity")
def user_activity(id: str, u=Depends(admin), s=Depends(db)):
    v = s.get(User, id)
    if not v:
        fail(404, "User not found")
    rows = list(
        s.scalars(
            select(Event)
            .where(Event.payload["actor_id"].as_string() == id)
            .order_by(Event.created.desc())
            .limit(100)
        )
    )
    codes = dict(
        s.execute(
            select(Case.id, Case.code).where(
                Case.id.in_([e.case_id for e in rows if e.case_id])
            )
        ).all()
    )
    return {
        "events": [audit_row(e, codes) for e in rows],
        "activeSessions": s.scalar(
            select(func.count())
            .select_from(Token)
            .where(Token.user_id == id, Token.expires > now())
        ),
        "scope": "Latest 100 events with stable actor identifiers; legacy events excluded.",
    }


_eval_lock = threading.Lock()


@app.post("/api/admin/evaluation/run")
def run_evaluation(request: Request, u=Depends(admin), s=Depends(db)):
    from .evaluate import evaluate

    if not _eval_lock.acquire(blocking=False):
        fail(409, "Evaluation already running")
    try:
        s.rollback()
        started = time.monotonic()
        result = evaluate()
        result["elapsedMs"] = round((time.monotonic() - started) * 1000)
        begin_write(s)
        u = authenticated_user(request, s, True)
        if u.role != "administrator":
            fail(403, "Administrator required")
        s.merge(Setting(id="evaluation", payload=result))
        log(s, u, "evaluation_completed", payload={"result": result})
        commit(s)
        return result
    finally:
        _eval_lock.release()


@app.post("/api/admin/rag/evaluation/run", status_code=202)
def run_rag_evaluation(request: Request, u=Depends(admin), s=Depends(db)):
    from .rag_runs import start_run

    if not _eval_lock.acquire(blocking=False):
        fail(409, "Evaluation already running")
    try:
        s.rollback()
        begin_write(s)
        u = authenticated_user(request, s, True)
        if u.role != "administrator":
            fail(403, "Administrator required")
        return start_run(s, u, _eval_lock)
    except Exception:
        _eval_lock.release()
        raise


@app.get("/api/admin/rag/evaluation")
def rag_evaluation(u=Depends(admin), s=Depends(db)):
    row = s.get(Setting, "rag_evaluation")
    return row.payload if row else None


@app.get("/api/admin/rag/evaluation/status")
def rag_evaluation_status(u=Depends(admin), s=Depends(db)):
    row = s.get(Setting, "rag_evaluation_run")
    return row.payload if row else {"status": "idle", "completed": 0, "total": 0}


@app.get("/api/admin/evaluation/history")
def evaluation_history(u=Depends(admin), s=Depends(db)):
    return [
        dict(id=e.id, timestamp=e.created, result=e.payload["result"])
        for e in s.scalars(
            select(Event)
            .where(Event.action == "evaluation_completed")
            .order_by(Event.created.desc())
            .limit(20)
        )
        if "result" in e.payload
    ]


_probe_lock = threading.Lock()


@app.post("/api/admin/models/probe")
def probe_models(request: Request, u=Depends(admin), s=Depends(db)):
    from . import clinical

    if not _probe_lock.acquire(blocking=False):
        fail(409, "A local model check is already running")
    try:
        # Test only fixed synthetic text; never send stored documents or accept a remote endpoint.
        s.rollback()
        checks = []

        def measure(name, fn):
            t = time.monotonic()
            try:
                detail = fn()
                passed = True
            except Exception:
                detail = "Unavailable, invalid response, or time budget exhausted"
                passed = False
            checks.append(
                dict(
                    name=name,
                    passed=passed,
                    detail=detail,
                    elapsedMs=round((time.monotonic() - t) * 1000),
                )
            )

        def inventory():
            tags = clinical.model_inventory(Budget(5))
            assert all(t in tags or t + ":latest" in tags for t in (MODEL, EMBED))
            return "Both configured tags installed"

        def embeddings():
            return f"Embedding dimension: {clinical.vectors(['Synthetic evidence test'], Budget(30)).shape[1]}"

        def generation():
            raw = clinical.local_call(
                "/api/generate",
                {
                    "model": MODEL,
                    "prompt": 'Return JSON {"ids":[1]} only.',
                    "stream": True,
                    "think": False,
                    "format": "json",
                    "options": {"temperature": 0, "num_predict": 256, "num_ctx": 1024},
                },
                budget=Budget(45),
            )
            assert json.loads(raw["response"]) == {"ids": [1]}
            return "Expected synthetic response received"

        measure("Model tags", inventory)
        measure("Embedding inference", embeddings)
        measure("LLM inference", generation)
        begin_write(s)
        u = authenticated_user(request, s, True)
        if u.role != "administrator":
            fail(403, "Administrator required")
        result = dict(
            timestamp=now(),
            model=MODEL,
            embeddingModel=EMBED,
            checks=checks,
            scope="Synthetic runtime smoke check, not clinical accuracy.",
        )
        log(s, u, "model_probe_completed", payload={"result": result})
        commit(s)
        return result
    finally:
        _probe_lock.release()


@app.get("/api/admin/models/probes")
def model_probes(u=Depends(admin), s=Depends(db)):
    return [
        e.payload["result"]
        for e in s.scalars(
            select(Event)
            .where(Event.action == "model_probe_completed")
            .order_by(Event.created.desc())
            .limit(20)
        )
        if "result" in e.payload
    ]


@app.get("/api/admin/resources")
def resources(u=Depends(admin), s=Depends(db)):
    import psutil

    memory = psutil.virtual_memory()
    disk = shutil.disk_usage(DATA)
    proc = psutil.Process()
    return dict(
        cpuLogical=os.cpu_count(),
        cpuPercent=psutil.cpu_percent(interval=0.1),
        memoryTotal=memory.total,
        memoryAvailable=memory.available,
        processMemory=proc.memory_info().rss,
        diskTotal=disk.total,
        diskFree=disk.free,
        workerEnabled=os.getenv("MEDAUDIT_WORKER", "1") == "1",
        worker=dict(_worker_state),
        queue=queue_control(u, s),
        jobs={
            k: s.scalar(select(func.count()).select_from(Job).where(Job.status == k))
            for k in ("queued", "running", "completed", "failed", "cancelled")
        },
        sampledAt=now(),
    )


@app.get("/api/admin/settings")
def settings(u=Depends(admin), s=Depends(db)):
    return dict(
        runtime_settings(s), model=MODEL, embeddingModel=EMBED, syntheticOnly=True
    )


@app.patch("/api/admin/settings")
def save_settings(a: SettingsPatch, u=Depends(admin), s=Depends(db)):
    s.merge(Setting(id="runtime", payload=a.model_dump()))
    log(s, u, "settings_updated", payload=a.model_dump())
    commit(s)
    return settings(u, s)


@app.get("/api/admin/backup")
def backup_list(u=Depends(admin), s=Depends(db)):
    return [
        dict(id=e.id, timestamp=e.created, **e.payload)
        for e in s.scalars(
            select(Event)
            .where(Event.action == "backup_created")
            .order_by(Event.created.desc())
        )
    ]


@app.post("/api/admin/backup/{id}/verify")
def verify_saved_backup(id: str, u=Depends(admin), s=Depends(db)):
    from .backup import verify_backup

    e = s.get(Event, id)
    if not e or e.action != "backup_created":
        fail(404, "Backup not found")
    name = e.payload.get("filename", "")
    if not re.fullmatch(r"backup-[a-f0-9-]{36}\.zip", name):
        fail(409, "Invalid backup reference")
    try:
        from .backup import file_digest

        path = DATA / "backups" / name
        if e.payload.get("sha256") and file_digest(path) != e.payload["sha256"]:
            raise ValueError("Archive checksum mismatch")
        manifest, _ = verify_backup(path)
    except Exception:
        fail(409, "Backup missing, damaged, or invalid")
    log(s, u, "backup_verified", payload={"filename": name})
    commit(s)
    return {"valid": True, "manifest": manifest}


_backup_lock = threading.Lock()


@app.post("/api/admin/backup")
def backup(request: Request, u=Depends(admin), s=Depends(db)):
    # Backup is stored locally, never sent to web client; includes credential hashes and synthetic originals.
    from .backup import make_backup, file_digest

    if not _backup_lock.acquire(blocking=False):
        fail(409, "Backup already running")
    try:
        s.rollback()
        try:
            name = make_backup(s)
        except (OSError, ValueError):
            fail(
                507,
                "Backup failed: check storage capacity, snapshot limits and database integrity",
            )
        begin_write(s)
        u = authenticated_user(request, s, True)
        if u.role != "administrator":
            fail(403, "Administrator required")
        log(
            s,
            u,
            "backup_created",
            payload={"filename": name, "sha256": file_digest(DATA / "backups" / name)},
        )
        commit(s)
        return {"filename": name}
    finally:
        _backup_lock.release()


def render_report(s, c, u, version=None):
    from .reporting import render

    ds = docs(s, c.id)
    fs = [
        f.payload
        for f in s.scalars(
            select(Finding).where(Finding.case_id == c.id).order_by(Finding.id)
        )
    ]
    events = list(
        s.scalars(
            select(Event)
            .where(Event.case_id == c.id, Event.action == "status_change")
            .order_by(Event.created)
        )
    )
    return render(c, ds, fs, events, summarize(ds), u.name, MODEL, now(), version)


def report_response(raw, filename):
    return Response(
        raw,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/cases/{id}/report")
def report(id: str, u=Depends(reviewer), s=Depends(db)):
    c = scoped(s, u, id)
    report_ready(s, id)
    if c.status in ("completed", "archived"):
        last = s.scalar(
            select(Report)
            .where(Report.case_id == id)
            .order_by(Report.version.desc())
            .limit(1)
        )
        if not last:
            fail(
                409,
                "Legacy finalized case has no saved report; reopen and finalize again",
            )
        if hashlib.sha256(last.content).hexdigest() != last.checksum:
            fail(409, "Saved report integrity check failed")
        return report_response(last.content, f"medaudit-final-v{last.version}.pdf")
    return report_response(render_report(s, c, u), "medaudit-draft.pdf")


@app.get("/api/cases/{id}/reports")
def report_history(id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    return [
        dict(
            id=r.id,
            version=r.version,
            created=r.created,
            creator=r.creator,
            sha256=r.checksum,
        )
        for r in s.scalars(
            select(Report).where(Report.case_id == id).order_by(Report.version.desc())
        )
    ]


@app.get("/api/cases/{id}/reports/{report_id}")
def report_version(id: str, report_id: str, u=Depends(reviewer), s=Depends(db)):
    scoped(s, u, id)
    r = s.get(Report, report_id)
    if not r or r.case_id != id:
        fail(404, "Report not found")
    if hashlib.sha256(r.content).hexdigest() != r.checksum:
        fail(409, "Saved report integrity check failed")
    return report_response(r.content, f"medaudit-final-v{r.version}.pdf")


# Serve production build from same origin, when available.
from fastapi.staticfiles import StaticFiles

frontend = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if frontend.is_dir():
    app.mount("/", StaticFiles(directory=frontend, html=True), name="frontend")
