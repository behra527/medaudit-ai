"""Scoped operational metrics and persistent in-app inbox; no clinical scores."""

from datetime import datetime, timezone, timedelta
from hashlib import sha256
from sqlalchemy import select, func
from .db import Case, Document, Finding, Job, Event, Setting, User

RESOLVED = ("expected_change", "not_applicable")
TERMINAL = ("completed", "failed", "cancelled")


def scope(u):
    q = Case.status != "discarded"
    if u.role != "administrator":
        q = q & (Case.owner == u.id)
    return q


def grouped(s, model, expression, u, *conditions):
    rows = s.execute(
        select(expression, func.count())
        .select_from(model)
        .join(Case, Case.id == model.case_id)
        .where(scope(u), *conditions)
        .group_by(expression)
    )
    return {str(k or "unknown"): n for k, n in rows}


def analytics(s, u, days=30):
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=days - 1)
    first = start.isoformat() + "T00:00:00"
    end = (today + timedelta(days=1)).isoformat() + "T00:00:00"
    cases = dict(
        s.execute(
            select(Case.status, func.count()).where(scope(u)).group_by(Case.status)
        ).all()
    )
    docs = grouped(s, Document, Document.payload["processingState"].as_string(), u)
    jobs = grouped(s, Job, Job.status, u)
    active = func.coalesce(Finding.payload["retired"].as_boolean(), False) == False
    reviews = grouped(
        s, Finding, Finding.payload["reviewStatus"].as_string(), u, active
    )
    categories = grouped(s, Finding, Finding.payload["category"].as_string(), u, active)
    historical = s.scalar(
        select(func.count())
        .select_from(Finding)
        .join(Case, Case.id == Finding.case_id)
        .where(scope(u), ~active)
    )
    totals = sum(reviews.values())
    resolved = sum(reviews.get(k, 0) for k in RESOLVED)
    actions = {
        "document_uploaded": "uploads",
        "document_processed": "processed",
        "status_change": "reviewDecisions",
        "case_finalized": "finalizations",
    }
    day = func.substr(Event.created, 1, 10)
    trend = {
        (start + timedelta(days=i)).isoformat(): dict(
            date=(start + timedelta(days=i)).isoformat(),
            **dict.fromkeys(actions.values(), 0),
        )
        for i in range(days)
    }
    rows = s.execute(
        select(day, Event.action, func.count())
        .join(Case, Case.id == Event.case_id)
        .where(
            scope(u),
            Event.action.in_(actions),
            Event.created >= first,
            Event.created < end,
        )
        .group_by(day, Event.action)
    )
    for date, action, count in rows:
        if date in trend:
            trend[date][actions[action]] = count
    # Pending is everything not explicitly resolved. Aggregate only, no clinical text.
    pending_expr = func.coalesce(
        Finding.payload["reviewStatus"].as_string(), "unknown"
    ).not_in(RESOLVED)
    backlog = list(
        s.execute(
            select(Case.id, Case.code, Case.status, func.count(Finding.id))
            .join(Finding, Finding.case_id == Case.id)
            .where(scope(u), active, pending_expr)
            .group_by(Case.id, Case.code, Case.status)
            .order_by(func.count(Finding.id).desc(), Case.id)
            .limit(51)
        )
    )
    return dict(
        scope="all_cases" if u.role == "administrator" else "assigned_cases",
        days=days,
        timezone="UTC",
        cases=cases,
        documents=docs,
        jobs=jobs,
        activeFindings=totals,
        retiredFindings=historical,
        unresolved=totals - resolved,
        resolved=resolved,
        resolutionPercent=round(100 * resolved / totals, 1) if totals else None,
        categories=categories,
        reviewStatuses=reviews,
        trend=list(trend.values()),
        backlog=[
            dict(caseId=i, caseCode=c, status=st, pending=n)
            for i, c, st, n in backlog[:50]
        ],
        backlogTruncated=len(backlog) > 50,
    )


def inbox(s, u):
    # Query projected job fields rather than originals or extracted text. Current terminal
    # job outcomes may disappear when retried; the audit log remains authoritative.
    completed = func.coalesce(
        Job.payload["completedAt"].as_string(),
        Job.payload["startedAt"].as_string(),
        Job.payload["createdAt"].as_string(),
    )
    rows = s.execute(
        select(Job.id, Job.case_id, Case.code, Job.status, completed)
        .join(Case, Case.id == Job.case_id)
        .where(scope(u), Job.status.in_(TERMINAL), completed.is_not(None))
        .order_by(completed.desc(), Job.id.desc())
        .limit(50)
    )
    items = []
    for jid, cid, code, status, stamp in rows:
        ident = sha256(f"job:{jid}:{status}:{stamp}".encode()).hexdigest()
        items.append(
            dict(
                id=ident,
                caseId=cid,
                caseCode=code,
                kind="job_" + status,
                timestamp=stamp,
                title={
                    "completed": "Document processing completed",
                    "failed": "Document processing failed",
                    "cancelled": "Document processing cancelled",
                }[status],
                target="jobs" if u.role == "administrator" else "library",
            )
        )
    actions = ("case_reassigned", "case_finalized", "case_reopened")
    for eid, cid, code, action, stamp in s.execute(
        select(Event.id, Event.case_id, Case.code, Event.action, Event.created)
        .join(Case, Case.id == Event.case_id)
        .where(scope(u), Event.action.in_(actions))
        .order_by(Event.created.desc(), Event.id.desc())
        .limit(50)
    ):
        items.append(
            dict(
                id=sha256(("event:" + eid).encode()).hexdigest(),
                caseId=cid,
                caseCode=code,
                kind=action,
                timestamp=stamp,
                title={
                    "case_reassigned": "Case assignment changed",
                    "case_finalized": "Audit report finalized",
                    "case_reopened": "Case reopened",
                }[action],
                target="audit_log"
                if u.role == "administrator"
                else ("reports" if action == "case_finalized" else "cases"),
            )
        )
    items.sort(key=lambda x: (x["timestamp"], x["id"]), reverse=True)
    row = s.get(Setting, "inbox:" + u.id)
    read = set(row.payload.get("read", [])) if row else set()
    items = [dict(x, read=x["id"] in read) for x in items[:50]]
    return dict(items=items, unread=sum(not x["read"] for x in items), limit=50)


def mark_read(s, u, ids):
    visible = {x["id"] for x in inbox(s, u)["items"]}
    # Mark only currently visible items. Never acknowledge a different user's event.
    if not set(ids) <= visible:
        raise ValueError("Notification is no longer available; refresh inbox")
    key = "inbox:" + u.id
    row = s.get(Setting, key)
    previous = row.payload.get("read", []) if row else []
    # Keep a bounded, per-user set, with the latest acknowledgements retained.
    s.merge(
        Setting(id=key, payload={"read": list(dict.fromkeys(previous + ids))[-200:]})
    )
