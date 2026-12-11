import os
from fastapi.testclient import TestClient
from app.main import app, process_one
from app import clinical
from app.db import init
import pytest

PW = "Synthetic-password-123"


@pytest.fixture(scope="module")
def env():
    with TestClient(app) as a, TestClient(app) as r, TestClient(app) as b:
        assert (
            a.post(
                "/api/auth/setup",
                json=dict(
                    name="Admin",
                    email="admin@local.test",
                    department="test-setup-secret",
                    password=PW,
                ),
            ).status_code
            == 200
        )
        assert (
            a.post(
                "/api/auth/login", json=dict(email="admin@local.test", password=PW)
            ).status_code
            == 200
        )
        ids = []
        codes = []
        for n, c in [("reviewer", r), ("other", b)]:
            z = a.post(
                "/api/users",
                json=dict(
                    name=n, email=n + "@local.test", department="QA", password=PW
                ),
            )
            assert z.status_code == 200, z.text
            ids.append(z.json()["account"]["id"])
            codes.append(z.json()["recoveryCode"])
            assert (
                c.post(
                    "/api/auth/login", json=dict(email=n + "@local.test", password=PW)
                ).status_code
                == 200
            )
        yield a, r, b, ids, codes


def test_auth_and_roles(env):
    a, r, b, _, _ = env
    assert TestClient(app).get("/api/state").status_code == 401
    assert r.get("/api/users").status_code == 403
    assert a.get("/api/cases").status_code == 403
    assert (
        a.post(
            "/api/auth/setup",
            json=dict(
                name="Again",
                email="new@local.test",
                department="test-setup-secret",
                password=PW,
            ),
        ).status_code
        == 409
    )
    assert "password" not in a.get("/api/users").json()[0]


def test_workflow(env, monkeypatch):
    a, r, b, _, _ = env
    z = r.post("/api/cases", json={"code": "CASE-1", "label": "Synthetic"})
    assert z.status_code == 200, z.text
    cid = z.json()["id"]
    assert b.get("/api/cases/" + cid + "/documents").status_code == 404
    assert (
        b.post("/api/cases/" + cid + "/search", json={"query": "drug"}).status_code
        == 404
    )
    for kind, txt in [
        (
            "admission_note",
            "Drug A 5 mg once daily\nNo known allergies\nFollow-up next week",
        ),
        ("discharge_summary", "Drug A 10 mg twice daily\nAllergy: Drug B"),
    ]:
        z = r.post(
            "/api/cases/" + cid + "/documents",
            data={"type": kind},
            files={"file": ("note.txt", txt.encode(), "text/plain")},
        )
        assert z.status_code == 200, z.text
        assert process_one()
        did = z.json()["id"]
        assert r.get("/api/documents/" + did + "/original").content == txt.encode()
        assert b.get("/api/documents/" + did + "/original").status_code == 404
        assert (
            r.post(
                "/api/cases/" + cid + "/documents",
                data={"type": kind},
                files={"file": ("note.txt", txt.encode(), "text/plain")},
            ).status_code
            == 409
        )
    fs = r.get("/api/cases/" + cid + "/findings").json()
    assert {f["category"] for f in fs} == {
        "dose_mismatch",
        "frequency_mismatch",
        "allergy_conflict",
        "missing_followup",
    }, fs
    f = fs[0]["id"]
    assert (
        b.patch(
            "/api/findings/" + f + "/review", json={"status": "expected_change"}
        ).status_code
        == 404
    )
    assert (
        r.patch(
            "/api/findings/" + f + "/review",
            json={"status": "expected_change", "notes": "Synthetic review"},
        ).status_code
        == 200
    )
    assert (
        r.get("/api/state").json()["reviewEvents"][0]["comment"] == "Synthetic review"
    )
    # Mock local model transport only, not actual model quality or FAISS.
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *a, **k: {"response": '{"ids":[1]}'} if a[0] == "/api/generate" else {},
    )
    result = r.post("/api/cases/" + cid + "/search", json={"query": "Drug A"}).json()
    assert result["results"]
    answer = r.post("/api/cases/" + cid + "/ask", json={"query": "Drug A"}).json()
    assert answer["citations"] and not answer["isAbstention"]
    assert r.post(
        "/api/cases/" + cid + "/ask", json={"query": "Which dose should I take?"}
    ).json()["isAbstention"]
    assert len(r.get("/api/cases/" + cid + "/answers").json()) == 2
    assert r.get("/api/cases/" + cid + "/report").content.startswith(b"%PDF")
    assert (
        a.get("/api/admin/jobs").json()[0]["taskName"].startswith("Extract and compare")
    )
    assert a.post("/api/admin/backup").status_code == 200
    assert a.get("/api/admin/backup").json()
    assert r.post("/api/cases/" + cid + "/archive").status_code == 409
    assert r.post("/api/cases/" + cid + "/finalize").status_code == 409
    assert (
        r.post(
            "/api/cases/" + cid + "/documents",
            data={"type": "medication_list"},
            files={"file": ("list.txt", b"Drug A 5 mg once daily", "text/plain")},
        ).status_code
        == 200
    )
    assert process_one()
    for item in r.get("/api/cases/" + cid + "/findings").json():
        assert (
            r.patch(
                "/api/findings/" + item["id"] + "/review",
                json={"status": "expected_change"},
            ).status_code
            == 200
        )
    assert r.post("/api/cases/" + cid + "/finalize").status_code == 200
    assert r.post("/api/cases/" + cid + "/archive").status_code == 200
    assert (
        r.patch(
            "/api/findings/" + f + "/review", json={"status": "not_applicable"}
        ).status_code
        == 409
    )


def test_pdf_failed_job_retry(env):
    import fitz

    a, r, b, _, _ = env
    cid = r.post(
        "/api/cases", json={"code": "PDF-CASE", "label": "Synthetic PDF"}
    ).json()["id"]
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((72, 72), "Drug A 5 mg once daily")
    raw = pdf.tobytes()
    pdf.close()
    z = r.post(
        "/api/cases/" + cid + "/documents",
        data={"type": "admission_note"},
        files={"file": ("real.pdf", raw, "application/pdf")},
    )
    assert z.status_code == 200
    assert process_one()
    doc = r.get("/api/cases/" + cid + "/documents").json()[0]
    assert doc["pageCount"] == 1 and doc["spans"][0]["page"] == 1
    z = r.post(
        "/api/cases/" + cid + "/documents",
        data={"type": "discharge_summary"},
        files={"file": ("bad.pdf", b"%PDF-broken", "application/pdf")},
    )
    assert z.status_code == 200
    assert process_one()
    j = next(
        j
        for j in r.get("/api/cases/" + cid + "/jobs").json()
        if j["status"] == "failed"
    )
    assert a.post("/api/jobs/" + j["id"] + "/retry").status_code == 200
    assert process_one()
    assert any(
        j["status"] == "failed" for j in r.get("/api/cases/" + cid + "/jobs").json()
    )
    assert (
        r.post(
            "/api/cases/" + cid + "/documents",
            data={"type": "admission_note"},
            files={"file": ("fake.pdf", b"not pdf", "application/pdf")},
        ).status_code
        == 422
    )


def test_reset_disable(env):
    a, r, b, ids, codes = env
    z = r.post(
        "/api/auth/reset",
        json={
            "email": "reviewer@local.test",
            "code": codes[0],
            "password": "New-synthetic-password-123",
        },
    )
    assert z.status_code == 200, z.text
    assert r.get("/api/auth/me").status_code == 401
    assert (
        r.post(
            "/api/auth/login",
            json={
                "email": "reviewer@local.test",
                "password": "New-synthetic-password-123",
            },
        ).status_code
        == 200
    )
    assert a.patch("/api/users/" + ids[0], json={"active": False}).status_code == 200
    assert r.get("/api/auth/me").status_code == 401


def test_lifecycle_and_version_history(env):
    import hashlib

    a, r, b, _, _ = env
    cid = b.post(
        "/api/cases", json={"code": "FINALIZATION", "label": "Synthetic"}
    ).json()["id"]
    route = "/api/cases/" + cid
    assert b.post(route + "/finalize").status_code == 409
    z = b.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={"file": ("broken.pdf", b"%PDF-broken", "application/pdf")},
    )
    did = z.json()["id"]
    assert process_one()
    assert b.get(route + "/report").status_code == 409
    assert (
        b.post(
            "/api/documents/" + did + "/reject",
            json={"reason": "Unreadable source; retain original"},
        ).status_code
        == 200
    )
    assert b.get("/api/documents/" + did + "/original").content == b"%PDF-broken"
    assert b.get(route + "/report").status_code == 409
    for kind, text in [
        ("admission_note", "Drug A 5 mg daily\nAllergies: latex"),
        ("medication_list", "Drug A 5 mg once daily"),
        ("discharge_summary", "Drug A 5 mg q24h\nAllergy: latex\nFollow-up tomorrow"),
    ]:
        assert (
            b.post(
                route + "/documents",
                data={"type": kind},
                files={"file": (kind + ".txt", text.encode(), "text/plain")},
            ).status_code
            == 200
        )
        assert process_one()
    assert not b.get(route + "/findings").json()
    assert b.post(route + "/finalize").status_code == 200
    raw = b.get(route + "/report").content
    history = b.get(route + "/reports").json()
    assert len(history) == 1 and history[0]["sha256"] == hashlib.sha256(raw).hexdigest()
    assert b.get(route + "/report").content == raw
    assert r.get(route + "/reports").status_code in (401, 404)
    assert (
        b.patch(route, json={"code": "CHANGED", "label": "Synthetic"}).status_code
        == 409
    )
    assert b.post(route + "/archive").status_code == 200
    assert b.post(route + "/reopen").status_code == 200
    assert (
        b.patch(route, json={"code": "CHANGED", "label": "Synthetic"}).status_code
        == 200
    )
    assert b.post(route + "/finalize").status_code == 200
    history = b.get(route + "/reports").json()
    assert [x["version"] for x in history] == [2, 1]
    assert b.get(route + "/reports/" + history[1]["id"]).content == raw


def test_change_own_password(env):
    _, _, b, _, _ = env
    with TestClient(app) as other:
        assert (
            other.post(
                "/api/auth/login", json={"email": "other@local.test", "password": PW}
            ).status_code
            == 200
        )
        assert (
            b.post(
                "/api/auth/change-password",
                json={
                    "current_password": "wrong",
                    "password": "New-password-synthetic-123",
                },
            ).status_code
            == 400
        )
        z = b.post(
            "/api/auth/change-password",
            json={"current_password": PW, "password": "New-password-synthetic-123"},
        )
        assert z.status_code == 200, z.text
        assert z.json()["recoveryCode"]
        assert other.get("/api/auth/me").status_code == 401
        assert b.get("/api/auth/me").status_code == 200
        assert b.post("/api/auth/logout").status_code == 200
        assert (
            b.post(
                "/api/auth/login",
                json={
                    "email": "other@local.test",
                    "password": "New-password-synthetic-123",
                },
            ).status_code
            == 200
        )


@pytest.fixture(scope="module")
def crud(env):
    a, _, _, _, _ = env
    with TestClient(app) as r, TestClient(app) as b:
        ids = []
        for name, c in [("crud-a", r), ("crud-b", b)]:
            data = dict(
                name=name, email=name + "@local.test", department="QA", password=PW
            )
            res = a.post("/api/users", json=data)
            assert res.status_code == 200, res.text
            ids.append(res.json()["account"]["id"])
            assert (
                c.post(
                    "/api/auth/login", json={"email": data["email"], "password": PW}
                ).status_code
                == 200
            )
        yield a, r, b, ids


def test_user_crud_and_profile(crud):
    a, r, b, ids = crud
    assert (
        a.post(
            "/api/users",
            json=dict(name="duplicate", email="CRUD-A@LOCAL.TEST", password=PW),
        ).status_code
        == 409
    )
    assert a.patch("/api/users/" + ids[0], json={"name": "   "}).status_code == 422
    assert (
        a.patch(
            "/api/users/" + ids[0], json={"name": "Reviewer A", "department": "Audit"}
        ).status_code
        == 200
    )
    assert r.get("/api/auth/me").json()["name"] == "Reviewer A"
    assert (
        r.patch(
            "/api/auth/me", json={"name": "Updated reviewer", "department": "QA"}
        ).status_code
        == 200
    )
    assert r.patch("/api/auth/me", json={"name": "  "}).status_code == 422
    assert r.get("/api/auth/me").json()["department"] == "QA"
    assert b.patch("/api/users/" + ids[0], json={"active": False}).status_code == 403
    assert a.patch("/api/users/" + ids[0], json={"active": False}).status_code == 200
    assert r.get("/api/auth/me").status_code == 401
    assert (
        r.post(
            "/api/auth/login", json={"email": "crud-a@local.test", "password": PW}
        ).status_code
        == 401
    )
    assert a.patch("/api/users/" + ids[0], json={"active": True}).status_code == 200
    assert (
        r.post(
            "/api/auth/login", json={"email": "crud-a@local.test", "password": PW}
        ).status_code
        == 200
    )
    assert r.get("/api/auth/me").json()["name"] == "Updated reviewer"
    assert (
        a.patch(
            "/api/users/" + a.get("/api/auth/me").json()["id"], json={"active": False}
        ).status_code
        == 404
    )


def test_case_crud_discard(crud):
    a, r, b, ids = crud

    def create(code):
        return r.post("/api/cases", json={"code": code, "label": "Synthetic"})

    res = create("CRUD-1")
    assert res.status_code == 200
    cid = res.json()["id"]
    route = "/api/cases/" + cid
    assert create(" CRUD-1 ").status_code == 409
    assert r.get(route).json()["caseCode"] == "CRUD-1"
    assert b.get(route).status_code == 404
    assert a.get(route).status_code == 403
    assert (
        r.patch(route, json={"code": "CRUD-EDIT", "label": "Updated"}).status_code
        == 200
    )
    assert r.get(route).json()["patientPseudonym"] == "Updated"
    second = create("CRUD-2").json()["id"]
    assert (
        r.patch(route, json={"code": "CRUD-2", "label": "Updated"}).status_code == 409
    )
    assert r.get(route).json()["caseCode"] == "CRUD-EDIT"
    assert b.delete(route).status_code == 404
    assert r.delete(route).status_code == 200
    assert r.get(route).status_code == 404
    assert cid not in [c["id"] for c in r.get("/api/cases").json()]
    assert r.delete(route).status_code == 404
    assert (
        r.post(
            "/api/cases/" + second + "/documents",
            data={"type": "admission_note"},
            files={"file": ("a.txt", b"Drug X 5 mg daily", "text/plain")},
        ).status_code
        == 200
    )
    assert r.delete("/api/cases/" + second).status_code == 409
    assert process_one()


def test_case_assignment(crud):
    a, r, b, ids = crud
    cid = r.post("/api/cases", json={"code": "TRANSFER", "label": "Synthetic"}).json()[
        "id"
    ]
    route = "/api/cases/" + cid
    assert a.get("/api/admin/cases").status_code == 200
    assert r.get("/api/admin/cases").status_code == 403
    assert (
        r.patch(
            "/api/admin/cases/" + cid + "/assignment", json={"reviewer_id": ids[1]}
        ).status_code
        == 403
    )
    assert (
        a.patch(
            "/api/admin/cases/" + cid + "/assignment", json={"reviewer_id": "unknown"}
        ).status_code
        == 404
    )
    assert (
        b.post("/api/cases", json={"code": "TRANSFER", "label": "Existing"}).status_code
        == 200
    )
    assert (
        a.patch(
            "/api/admin/cases/" + cid + "/assignment", json={"reviewer_id": ids[1]}
        ).status_code
        == 409
    )
    bc = next(
        c["id"] for c in b.get("/api/cases").json() if c["caseCode"] == "TRANSFER"
    )
    assert (
        b.patch(
            "/api/cases/" + bc, json={"code": "TRANSFER-OTHER", "label": "Existing"}
        ).status_code
        == 200
    )
    assert (
        a.patch(
            "/api/admin/cases/" + cid + "/assignment", json={"reviewer_id": ids[1]}
        ).status_code
        == 200
    )
    assert r.get(route).status_code == 404
    assert b.get(route).status_code == 200
    assert cid in [c["id"] for c in b.get("/api/state").json()["cases"]]
    assert cid not in [c["id"] for c in r.get("/api/state").json()["cases"]]
    assert any(
        e["action"] == "case_reassigned" and e["details"]["new_owner"] == ids[1]
        for e in a.get("/api/admin/audit").json()
    )


def test_document_crud_and_retirement(crud, monkeypatch):
    a, r, b, ids = crud
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline test")),
    )
    cid = r.post(
        "/api/cases", json={"code": "DOCUMENT-CRUD", "label": "Synthetic"}
    ).json()["id"]
    route = "/api/cases/" + cid

    def put(kind, text, name="doc.txt", mime="text/plain"):
        return r.post(
            route + "/documents",
            data={"type": kind},
            files={"file": (name, text, mime)},
        )

    assert put("invalid", b"Drug X 5 mg").status_code == 422
    assert put("admission_note", b"").status_code == 422
    assert put("admission_note", b"   ").status_code == 422
    assert put("admission_note", b"\x00abc").status_code == 422
    first = put("admission_note", b"Drug X 5 mg daily\nAllergy: latex").json()["id"]
    assert process_one()
    second = put(
        "discharge_summary", b"Drug X 10 mg daily\nFollow-up tomorrow\nUNIQUEWITHDRAW"
    ).json()["id"]
    assert process_one()
    assert r.get("/api/documents/" + first + "/original").status_code == 200
    assert b.get("/api/documents/" + first + "/original").status_code == 404
    fs = r.get(route + "/findings").json()
    assert any(f["category"] == "dose_mismatch" for f in fs)
    f = fs[0]["id"]
    assert (
        r.patch(
            "/api/findings/" + f + "/review",
            json={"status": "expected_change", "notes": "original decision"},
        ).status_code
        == 200
    )
    assert (
        b.post(
            "/api/documents/" + second + "/withdraw", json={"reason": "wrong version"}
        ).status_code
        == 404
    )
    assert (
        r.post(
            "/api/documents/" + second + "/withdraw", json={"reason": "  "}
        ).status_code
        == 422
    )
    assert (
        r.post(
            "/api/documents/" + second + "/withdraw", json={"reason": "wrong version"}
        ).status_code
        == 200
    )
    assert (
        r.post(
            "/api/documents/" + second + "/withdraw", json={"reason": "again"}
        ).status_code
        == 409
    )
    assert r.get("/api/documents/" + second + "/original").content.endswith(
        b"UNIQUEWITHDRAW"
    )
    assert not r.get(route + "/findings").json()
    assert any(
        f["retired"] and f.get("reviewerNotes") == "original decision"
        for f in r.get(route + "/findings/history").json()
    )
    assert (
        r.patch(
            "/api/findings/" + f + "/review", json={"status": "not_applicable"}
        ).status_code
        == 409
    )
    assert not r.post(route + "/search", json={"query": "UNIQUEWITHDRAW"}).json()[
        "results"
    ]
    assert r.post(route + "/search", json={"query": "   "}).status_code == 422
    assert r.post(route + "/ask", json={"query": "   "}).status_code == 422
    replacement = put(
        "discharge_summary", b"Drug X 5 mg once daily\nFollow-up tomorrow"
    ).json()["id"]
    assert process_one()
    queued = put("medication_list", b"Drug X 5 mg daily\nqueued original").json()["id"]
    assert (
        r.post(
            "/api/documents/" + queued + "/withdraw", json={"reason": "wrong document"}
        ).status_code
        == 200
    )
    assert not process_one()
    assert any(j["status"] == "cancelled" for j in r.get(route + "/jobs").json())
    assert r.post(route + "/finalize").status_code == 409
    assert put("medication_list", b"Drug X 5 mg once daily").status_code == 200
    assert process_one()
    assert r.post(route + "/finalize").status_code == 200
    assert (
        r.post(
            "/api/documents/" + replacement + "/withdraw", json={"reason": "late edit"}
        ).status_code
        == 409
    )
    from app.db import Session, SourceSpan, ClinicalFact
    from sqlalchemy import select

    with Session() as s:
        assert list(
            s.scalars(select(SourceSpan).where(SourceSpan.document_id == second))
        )
        for fact in s.scalars(
            select(ClinicalFact).where(ClinicalFact.document_id == first)
        ):
            assert s.get(SourceSpan, fact.source_span_id).document_id == first


def test_settings_and_session_crud(crud):
    a, r, b, ids = crud
    assert (
        r.patch(
            "/api/admin/settings", json={"uploadLimitMB": 1, "sessionHours": 1}
        ).status_code
        == 403
    )
    assert (
        a.patch(
            "/api/admin/settings", json={"uploadLimitMB": 16, "sessionHours": 1}
        ).status_code
        == 422
    )
    assert (
        a.patch(
            "/api/admin/settings", json={"uploadLimitMB": 1, "sessionHours": 2}
        ).status_code
        == 200
    )
    assert a.get("/api/admin/settings").json()["uploadLimitMB"] == 1
    assert r.get("/api/state").json()["uploadLimitMB"] == 1
    cid = r.post("/api/cases", json={"code": "LIMIT", "label": "Synthetic"}).json()[
        "id"
    ]
    route = "/api/cases/" + cid
    assert (
        r.post(
            route + "/documents",
            data={"type": "admission_note"},
            files={"file": ("large.txt", b"x" * (1024 * 1024 + 1), "text/plain")},
        ).status_code
        == 413
    )
    with TestClient(app) as other:
        res = other.post(
            "/api/auth/login", json={"email": "crud-a@local.test", "password": PW}
        )
        assert res.status_code == 200
        assert "Max-Age=7200" in res.headers["set-cookie"]
        assert len(r.get("/api/auth/sessions").json()) >= 2
        assert r.delete("/api/auth/sessions/others").status_code == 200
        assert other.get("/api/auth/me").status_code == 401
        assert len(r.get("/api/auth/sessions").json()) == 1
    assert (
        a.patch(
            "/api/admin/settings", json={"uploadLimitMB": 15, "sessionHours": 8}
        ).status_code
        == 200
    )
    assert a.get("/api/admin/models").status_code == 200
    assert r.get("/api/admin/models").status_code == 403
    assert "free" in a.get("/api/admin/status").json()["disk"]


def test_backup_integrity_and_tamper(crud):
    a, r, b, ids = crud
    from app.db import DATA
    from app.backup import verify_backup
    import zipfile, json

    z = a.post("/api/admin/backup")
    assert z.status_code == 200, z.text
    name = z.json()["filename"]
    entry = next(x for x in a.get("/api/admin/backup").json() if x["filename"] == name)
    assert r.post("/api/admin/backup/" + entry["id"] + "/verify").status_code == 403
    assert a.post("/api/admin/backup/" + entry["id"] + "/verify").json()["valid"]
    path = DATA / "backups" / name
    manifest, rows = verify_backup(path)
    assert (
        manifest["counts"]["source_spans"] > 0
        and manifest["counts"]["clinical_facts"] > 0
    )
    assert "sessions" not in rows
    original_bytes = path.read_bytes()
    with zipfile.ZipFile(path) as z:
        contents = {n: z.read(n) for n in z.namelist()}
    try:
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("database.json", contents["database.json"] + b" ")
            z.writestr("manifest.json", contents["manifest.json"])
        assert a.post("/api/admin/backup/" + entry["id"] + "/verify").status_code == 409
    finally:
        path.write_bytes(original_bytes)
    assert a.post("/api/admin/backup/" + entry["id"] + "/verify").status_code == 200


def test_conservative_extraction_and_offsets():
    from types import SimpleNamespace
    from app.clinical import extract, compare, parse_medication

    assert parse_medication("Drug A 100 mg tablet")["status"] == "uncertain"
    d = parse_medication("Drug A 100 mg tablet; dose 50 mg twice daily")
    assert (
        d["strength"] == "100 mg"
        and d["normalized"] == "50 mg"
        and d["frequency"] == "twice daily"
    )
    assert parse_medication("Historical: Drug A 5 mg daily")["context"] == "historical"
    assert parse_medication("Stopped: Drug A 5 mg daily")["context"] == "not_current"
    assert (
        parse_medication("Drug A 5 mg daily discontinued")["context"] == "not_current"
    )
    assert parse_medication("• Drug A 1 g q24h")["normalized"] == "1000 mg"

    def doc(id, kind, text):
        return extract(
            SimpleNamespace(
                id=id,
                filename=id + ".txt",
                mime="text/plain",
                original=text.encode(),
                payload={"type": kind},
            )
        )

    a = doc(
        "a", "admission_note", "😀 Synthetic\n  Drug A 5 mg daily\n  Drug A 5 mg daily"
    )
    for span in a["spans"]:
        assert (
            a["content"][span["startOffset"] : span["endOffset"]] == span["sourceText"]
        )
    assert a["spans"][1]["startOffset"] != a["spans"][2]["startOffset"]
    b = doc("b", "discharge_summary", "Stopped: Drug A 10 mg daily\nFollow-up tomorrow")
    assert not compare("case", [a, b])
    c = doc("c", "discharge_summary", "Drug A 10 mg tablet\nFollow-up tomorrow")
    assert not compare("case", [a, c])


def test_document_versions_and_job_cancellation(crud):
    a, r, b, _ = crud
    cid = r.post(
        "/api/cases", json={"code": "VERSIONING", "label": "Synthetic"}
    ).json()["id"]
    route = "/api/cases/" + cid

    def put(text, kind="admission_note", parent=None):
        data = {"type": kind}
        if parent:
            data["replaces"] = parent
        return r.post(
            route + "/documents",
            data=data,
            files={"file": ("source.txt", text, "text/plain")},
        )

    d = put(b"Drug A 5 mg daily").json()
    jid = r.get(route + "/jobs").json()[0]["id"]
    assert d["version"] == 1
    assert put(b"Drug A 6 mg daily", parent=d["id"]).status_code == 409
    assert (
        b.post(
            "/api/jobs/" + jid + "/cancel", json={"reason": "not authorized"}
        ).status_code
        == 404
    )
    assert (
        a.post("/api/jobs/" + jid + "/cancel", json={"reason": " "}).status_code == 422
    )
    assert (
        a.post(
            "/api/jobs/" + jid + "/cancel", json={"reason": "wrong source"}
        ).status_code
        == 200
    )
    assert a.post("/api/jobs/" + jid + "/retry").status_code == 409
    assert (
        a.post("/api/jobs/" + jid + "/cancel", json={"reason": "duplicate"}).status_code
        == 409
    )
    assert (
        put(b"Drug A 6 mg daily", kind="medication_list", parent=d["id"]).status_code
        == 409
    )
    assert put(b"Drug A 6 mg daily", parent="unknown").status_code == 404
    v = put(b"Drug A 6 mg daily", parent=d["id"])
    assert v.status_code == 200, v.text
    assert v.json()["version"] == 2 and v.json()["replacesDocumentId"] == d["id"]
    assert put(b"Drug A 7 mg daily", parent=d["id"]).status_code == 409
    assert process_one()
    assert (
        r.get("/api/documents/" + d["id"] + "/original").content == b"Drug A 5 mg daily"
    )
    assert (
        r.get("/api/documents/" + v.json()["id"] + "/original").content
        == b"Drug A 6 mg daily"
    )


def test_release6_clinical_workflow(crud, monkeypatch):
    a, r, b, _ = crud
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline test")),
    )
    cid = r.post(
        "/api/cases", json={"code": "RELEASE6-NLP", "label": "Synthetic QA"}
    ).json()["id"]
    route = "/api/cases/" + cid
    for kind, text in [
        (
            "admission_note",
            "Document date: 2026-11-01\nDrug A 5 mg daily; Drug B 10 mg BID\nAllergy: no allergy to latex",
        ),
        ("medication_list", "Drug A 5 mg daily; Drug B 10 mg twice daily"),
        (
            "discharge_summary",
            "Document date: 2026-11-03\nComplete medication list:\nDrug A 10 mg daily\nAllergy: latex\nFollow-up in 7 days",
        ),
    ]:
        z = r.post(
            route + "/documents",
            data={"type": kind},
            files={"file": ("note.txt", text.encode(), "text/plain")},
        )
        assert z.status_code == 200, z.text
        assert process_one()
    fs = r.get(route + "/findings").json()
    assert {f["category"] for f in fs} == {
        "dose_mismatch",
        "allergy_conflict",
        "omitted_medication",
    }
    docs = r.get(route + "/documents").json()
    byid = {d["id"]: d for d in docs}
    assert all(d["extractionVersion"] == "clinical-rules-v4" for d in docs)
    for f in fs:
        assert f["ruleId"].endswith("-v4")
        for k in ("admissionEvidence", "dischargeEvidence"):
            s = f[k]
            d = byid[s["documentId"]]
            assert d["content"][s["startOffset"] : s["endOffset"]] == s["sourceText"]
        assert (
            b.patch(
                "/api/findings/" + f["id"] + "/review",
                json={"status": "not_applicable"},
            ).status_code
            == 404
        )
        assert (
            r.patch(
                "/api/findings/" + f["id"] + "/review",
                json={"status": "requires_clarification", "notes": "Synthetic QA"},
            ).status_code
            == 200
        )
    assert r.post(route + "/finalize").status_code == 409
    for f in fs:
        assert (
            r.patch(
                "/api/findings/" + f["id"] + "/review",
                json={
                    "status": "expected_change",
                    "notes": "Reviewed original evidence",
                },
            ).status_code
            == 200
        )
    assert r.post(route + "/finalize").status_code == 200
    assert r.get(route + "/report").content.startswith(b"%PDF")


def test_release7_cancel_and_scoping(crud, monkeypatch):
    import threading, uuid
    from concurrent.futures import ThreadPoolExecutor

    a, r, b, _ = crud
    cid = r.post("/api/cases", json={"code": "R7-CANCEL", "label": "Synthetic"}).json()[
        "id"
    ]
    route = "/api/cases/" + cid
    entered = threading.Event()
    resume = threading.Event()

    def transport(path, *args, **kw):
        if path == "/api/generate":
            entered.set()
            assert resume.wait(5)
            return {"response": '{"ids":[1]}'}
        raise OSError("offline embeddings")

    monkeypatch.setattr(clinical, "local_call", transport)
    z = r.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={"file": ("note.txt", b"Drug A 5 mg daily", "text/plain")},
    )
    assert z.status_code == 200
    assert process_one()
    rid = str(uuid.uuid4())
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(
            r.post, route + "/ask", json={"query": "Drug A", "requestId": rid}
        )
        try:
            assert entered.wait(5)
            assert b.post(route + "/ai/" + rid + "/cancel").status_code == 404
            assert r.post(route + "/ai/" + rid + "/cancel").json()["cancelRequested"]
        finally:
            resume.set()
        assert future.result(timeout=5).status_code == 409
    assert r.get(route + "/answers").json() == []
    assert r.post(route + "/ai/" + rid + "/cancel").status_code == 404
    assert b.get(route + "/ai/status").status_code == 404
    assert r.get(route + "/ai/status").json()["modelAvailable"] is False


def test_release7_stale_evidence_rejected(crud, monkeypatch):
    import threading, uuid
    from concurrent.futures import ThreadPoolExecutor

    a, r, b, _ = crud
    cid = r.post("/api/cases", json={"code": "R7-STALE", "label": "Synthetic"}).json()[
        "id"
    ]
    route = "/api/cases/" + cid
    entered = threading.Event()
    resume = threading.Event()

    def transport(path, *args, **kw):
        if path == "/api/generate":
            entered.set()
            assert resume.wait(5)
            return {"response": '{"ids":[1]}'}
        raise OSError("offline embeddings")

    monkeypatch.setattr(clinical, "local_call", transport)
    z = r.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={"file": ("note.txt", b"Drug A 5 mg daily", "text/plain")},
    )
    assert z.status_code == 200
    assert process_one()
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(
            r.post,
            route + "/ask",
            json={"query": "Drug A", "requestId": str(uuid.uuid4())},
        )
        try:
            assert entered.wait(5)
            assert (
                r.post(
                    "/api/documents/" + z.json()["id"] + "/withdraw",
                    json={"reason": "Wrong synthetic version"},
                ).status_code
                == 200
            )
        finally:
            resume.set()
        assert future.result(timeout=5).status_code == 409
    assert r.get(route + "/answers").json() == []


def test_release8_operations(crud):
    a, r, b, ids = crud
    assert r.get("/api/admin/resources").status_code == 403
    assert r.patch("/api/admin/queue-control", json={"paused": True}).status_code == 403
    assert a.patch("/api/admin/queue-control", json={"paused": True}).json()["paused"]
    cid = r.post("/api/cases", json={"code": "R8-PAUSE", "label": "Synthetic"}).json()[
        "id"
    ]
    route = "/api/cases/" + cid
    z = r.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={"file": ("note.txt", b"Drug A 5 mg daily", "text/plain")},
    )
    assert z.status_code == 200
    assert not process_one()
    assert r.get(route + "/jobs").json()[0]["status"] == "queued"
    assert a.get("/api/admin/resources").json()["queue"]["paused"]
    assert (
        a.patch("/api/admin/queue-control", json={"paused": False}).status_code == 200
    )
    assert process_one()
    assert r.get(route + "/jobs").json()[0]["status"] == "completed"
    for path in [
        "/api/admin/audit/events",
        "/api/admin/audit/export",
        "/api/admin/evaluation/history",
        "/api/admin/users/" + ids[0] + "/activity",
    ]:
        assert r.get(path).status_code == 403
    assert r.post("/api/admin/evaluation/run").status_code == 403
    page = a.get(
        "/api/admin/audit/events", params={"action": "queue_paused", "size": 1}
    ).json()
    assert page["total"] >= 1 and len(page["items"]) == 1
    assert all(e["action"] == "queue_paused" for e in page["items"])
    assert a.get("/api/admin/audit/events?start=bad").status_code == 422
    assert (
        a.get("/api/admin/audit/events?start=2026-11-30&end=2026-11-29").status_code
        == 422
    )
    assert a.get("/api/admin/audit/events?size=101").status_code == 422
    csv = a.get("/api/admin/audit/export?action=queue_paused")
    assert (
        csv.status_code == 200
        and "queue_paused" in csv.text
        and "queue_resumed" not in csv.text
    )
    activity = a.get("/api/admin/users/" + ids[0] + "/activity").json()
    assert activity["events"] and all(
        e["details"]["actor_id"] == ids[0] for e in activity["events"]
    )
    assert a.get("/api/admin/users/unknown/activity").status_code == 404
    run = a.post("/api/admin/evaluation/run")
    assert run.status_code == 200, run.text
    assert run.json()["cases"] == 50
    assert a.get("/api/admin/evaluation/history").json()[0]["result"]["cases"] == 50
    assert a.get("/api/admin/evaluation").json()["results"]["cases"] == 50


def test_release8_individual_session_revocation(crud):
    a, r, b, ids = crud
    email = r.get("/api/auth/me").json()["email"]
    with TestClient(app) as second:
        # CRUD fixture may change password in earlier tests; get another session using the unaffected reviewer.
        email = b.get("/api/auth/me").json()["email"]
        assert (
            second.post(
                "/api/auth/login", json={"email": email, "password": PW}
            ).status_code
            == 200
        )
        sessions = b.get("/api/auth/sessions").json()
        target = next(x for x in sessions if not x["current"])
        own = next(x for x in sessions if x["current"])
        assert r.delete("/api/auth/sessions/" + target["id"]).status_code == 404
        assert b.delete("/api/auth/sessions/" + own["id"]).status_code == 409
        assert b.delete("/api/auth/sessions/" + target["id"]).status_code == 200
        assert (
            second.get("/api/auth/me").status_code == 401
            and b.get("/api/auth/me").status_code == 200
        )
        assert b.delete("/api/auth/sessions/" + target["id"]).status_code == 404


def test_release8_running_cancel(crud, monkeypatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from app import main

    a, r, b, _ = crud
    cid = r.post(
        "/api/cases", json={"code": "R8-RUNNING", "label": "Synthetic"}
    ).json()["id"]
    route = "/api/cases/" + cid
    z = r.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={"file": ("note.txt", b"Drug A 5 mg daily", "text/plain")},
    )
    assert z.status_code == 200
    did = z.json()["id"]
    jid = r.get(route + "/jobs").json()[0]["id"]
    entered = threading.Event()
    resume = threading.Event()
    original = main.extract

    def wait_extract(d):
        if d.id == did:
            entered.set()
            assert resume.wait(5)
        return original(d)

    monkeypatch.setattr(main, "extract", wait_extract)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(process_one)
        try:
            assert entered.wait(5)
            assert (
                b.post(
                    "/api/jobs/" + jid + "/cancel", json={"reason": "not authorized"}
                ).status_code
                == 404
            )
            assert (
                r.post(
                    "/api/jobs/" + jid + "/cancel", json={"reason": "Wrong source"}
                ).status_code
                == 200
            )
        finally:
            resume.set()
        assert future.result(timeout=5)
    assert r.get(route + "/jobs").json()[0]["status"] == "cancelled"
    assert r.get(route + "/documents").json()[0]["processingState"] == "rejected"
    assert r.get("/api/documents/" + did + "/original").content == b"Drug A 5 mg daily"
    assert r.get(route + "/findings").json() == []


def test_release8_model_probe(crud, monkeypatch):
    a, r, b, _ = crud
    assert r.post("/api/admin/models/probe").status_code == 403

    def transport(path, *args, **kwargs):
        if path == "/api/tags":
            return {"models": [{"name": clinical.MODEL}, {"name": clinical.EMBED}]}
        if path == "/api/embed":
            return {"embeddings": [[1.0, 0.0]]}
        if path == "/api/generate":
            return {"response": '{"ids":[1]}'}

    monkeypatch.setattr(clinical, "local_call", transport)
    z = a.post("/api/admin/models/probe")
    assert z.status_code == 200, z.text
    assert all(c["passed"] for c in z.json()["checks"])
    assert a.get("/api/admin/models/probes").json()[0]["checks"][0]["passed"]
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *a, **k: (_ for _ in ()).throw(OSError("offline")),
    )
    z = a.post("/api/admin/models/probe")
    assert z.status_code == 200 and not any(c["passed"] for c in z.json()["checks"])


def test_release8_audit_pagination_and_csv_safety(crud):
    from app.db import Session, Event
    import csv, io

    a, r, b, _ = crud
    with Session() as s:
        s.add_all(
            [
                Event(
                    actor="=synthetic-actor",
                    action="r8-pagination-fixture",
                    payload={"secret": "do not export", "actor_id": "test-id"},
                )
                for _ in range(1005)
            ]
        )
        s.commit()
    p = a.get(
        "/api/admin/audit/events",
        params={"action": "r8-pagination-fixture", "page": 11, "size": 100},
    ).json()
    assert (
        p["total"] == 1005
        and len(p["items"]) == 5
        and all("secret" not in x["details"] for x in p["items"])
    )
    res = a.get("/api/admin/audit/export", params={"action": "r8-pagination-fixture"})
    rows = list(csv.reader(io.StringIO(res.text)))
    assert (
        len(rows) == 1006
        and rows[1][1] == "'=synthetic-actor"
        and "do not export" not in res.text
    )


# Adversarial requests, parallel API mutations, and record integrity.
def test_r9_request_security(crud):
    from app.security import MAX_JSON_BODY, MAX_UPLOAD_BODY

    a, r, b, _ = crud
    assert (
        r.get("/api/auth/me", headers={"Host": "untrusted.example"}).status_code == 400
    )
    assert (
        r.post(
            "/api/cases",
            json={"code": "X", "label": "X"},
            headers={"Origin": "https://untrusted.example"},
        ).status_code
        == 403
    )
    assert (
        r.post(
            "/api/cases",
            json={"code": "X", "label": "X"},
            headers={"Sec-Fetch-Site": "cross-site"},
        ).status_code
        == 403
    )
    response = r.get("/api/auth/me")
    assert response.status_code == 200
    for h in (
        "content-security-policy",
        "x-content-type-options",
        "x-frame-options",
        "referrer-policy",
        "permissions-policy",
        "cache-control",
    ):
        assert h in response.headers
    assert (
        r.post(
            "/api/cases",
            content=b" " * (MAX_JSON_BODY + 1),
            headers={"Content-Type": "application/json"},
        ).status_code
        == 413
    )
    assert (
        r.post(
            "/api/cases",
            content=iter([b" " * 65536] * 3),
            headers={"Content-Type": "application/json"},
        ).status_code
        == 413
    )
    assert (
        r.post(
            "/api/cases/missing/documents",
            content=b"",
            headers={
                "Content-Type": "multipart/form-data; boundary=test",
                "Content-Length": str(MAX_UPLOAD_BODY + 1),
            },
        ).status_code
        == 413
    )
    assert (
        r.post(
            "/api/cases",
            json={"code": "R9-ORIGIN", "label": "Allowed"},
            headers={"Origin": "http://localhost:5173"},
        ).status_code
        == 200
    )


def test_r9_parallel_duplicate_crud(crud):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    a, r, b, _ = crud

    def parallel(fn):
        gate = Barrier(2)

        def run(i):
            gate.wait()
            return fn(i)

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(run, range(2)))

    results = parallel(
        lambda i: r.post(
            "/api/cases",
            json={"code": "R9-DUPLICATE", "label": "Concurrent synthetic case"},
        )
    )
    assert sorted(z.status_code for z in results) == [200, 409]
    cid = next(z.json()["id"] for z in results if z.status_code == 200)
    route = "/api/cases/" + cid
    results = parallel(
        lambda i: r.post(
            route + "/documents",
            data={"type": "admission_note"},
            files={"file": ("same.txt", b"Drug A 5 mg daily", "text/plain")},
        )
    )
    assert sorted(z.status_code for z in results) == [200, 409]
    assert (
        len(r.get(route + "/documents").json())
        == len(r.get(route + "/jobs").json())
        == 1
    )
    assert process_one()


def test_r9_recovery_code_concurrency(crud):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    a, r, b, _ = crud
    email = "r9-recovery@local.test"
    z = a.post(
        "/api/users", json=dict(name="Recovery fixture", email=email, password=PW)
    )
    assert z.status_code == 200
    recovery = z.json()["recoveryCode"]
    gate = Barrier(2)

    def reset_once(i):
        gate.wait()
        return TestClient(app).post(
            "/api/auth/reset",
            json={"email": email, "code": recovery, "password": PW + str(i)},
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(reset_once, range(2)))
    assert sorted(z.status_code for z in results) == [200, 400]
    winner = next(i for i, z in enumerate(results) if z.status_code == 200)
    assert (
        TestClient(app)
        .post("/api/auth/login", json={"email": email, "password": PW + str(winner)})
        .status_code
        == 200
    )
    assert (
        TestClient(app)
        .post(
            "/api/auth/reset", json={"email": email, "code": recovery, "password": PW}
        )
        .status_code
        == 400
    )


def test_r9_finalization_and_review_idempotence(crud):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    a, r, b, _ = crud
    cid = r.post(
        "/api/cases", json={"code": "R9-FINALIZE", "label": "Synthetic"}
    ).json()["id"]
    route = "/api/cases/" + cid
    for kind, text in [
        ("admission_note", "Drug A 5 mg daily"),
        ("medication_list", "Drug A 5 mg daily\nList"),
        ("discharge_summary", "Drug A 10 mg daily\nFollow-up tomorrow"),
    ]:
        assert (
            r.post(
                route + "/documents",
                data={"type": kind},
                files={"file": ("note.txt", text.encode(), "text/plain")},
            ).status_code
            == 200
        )
        assert process_one()
    fs = r.get(route + "/findings").json()
    assert fs
    for f in fs:
        for _ in range(2):
            assert (
                r.patch(
                    "/api/findings/" + f["id"] + "/review",
                    json={"status": "expected_change", "notes": "same decision"},
                ).status_code
                == 200
            )
    history = [
        e for e in r.get("/api/state").json()["reviewEvents"] if e["caseId"] == cid
    ]
    assert len(history) == len(fs)
    gate = Barrier(2)

    def finalize(i):
        gate.wait()
        return r.post(route + "/finalize")

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(finalize, range(2)))
    assert sorted(z.status_code for z in results) == [200, 409]
    assert len(r.get(route + "/reports").json()) == 1
    # Deliberately corrupt saved PDF and original bytes; both must fail closed.
    from app.db import Session, Report, Document
    from sqlalchemy import select

    report_id = r.get(route + "/reports").json()[0]["id"]
    doc_id = r.get(route + "/documents").json()[0]["id"]
    with Session() as s:
        rep = s.get(Report, report_id)
        doc = s.get(Document, doc_id)
        orig_pdf = rep.content
        orig_doc = doc.original
        rep.content = b"%PDF-tampered"
        doc.original = b"changed"
        s.commit()
    try:
        assert r.get(route + "/report").status_code == 409
        assert r.get(route + "/reports/" + report_id).status_code == 409
        assert r.get("/api/documents/" + doc_id + "/original").status_code == 409
    finally:
        with Session() as s:
            s.get(Report, report_id).content = orig_pdf
            s.get(Document, doc_id).original = orig_doc
            s.commit()
    assert r.get(route + "/report").content == orig_pdf


def test_r9_worker_guard(tmp_path):
    from app.worker_guard import WorkerGuard

    first = WorkerGuard(tmp_path / "worker.lock")
    second = WorkerGuard(tmp_path / "worker.lock")
    first.acquire()
    try:
        with pytest.raises(RuntimeError):
            second.acquire()
    finally:
        first.close()
    second.acquire()
    second.close()


def test_r9_extraction_limits_and_checksum():
    from types import SimpleNamespace
    from app.clinical import extract, MAX_EXTRACTED_CHARS

    d = SimpleNamespace(
        id="limit",
        filename="limit.txt",
        mime="text/plain",
        original=b"a" * (MAX_EXTRACTED_CHARS + 1),
        payload={"type": "admission_note"},
    )
    with pytest.raises(ValueError, match="limit"):
        extract(d)
    d.original = b"Drug A 5 mg daily"
    d.checksum = "0" * 64
    with pytest.raises(ValueError, match="integrity"):
        extract(d)


def test_r9_throttle_rotating_accounts(monkeypatch):
    from app import main
    from fastapi import HTTPException

    monkeypatch.setattr(main, "_attempts", {})
    for i in range(40):
        main.throttle("login:synthetic-ip|" + str(i), failed=True)
    with pytest.raises(HTTPException) as e:
        main.throttle("login:synthetic-ip|different")
    assert e.value.status_code == 429


def test_r9_backup_manifest_removal(crud):
    from app.db import DATA
    from pathlib import Path
    import zipfile

    a, r, b, _ = crud
    z = a.post("/api/admin/backup")
    assert z.status_code == 200, z.text
    name = z.json()["filename"]
    entry = next(x for x in a.get("/api/admin/backup").json() if x["filename"] == name)
    assert entry["sha256"]
    path = DATA / "backups" / name
    original = path.read_bytes()
    with zipfile.ZipFile(path) as arc:
        raw = arc.read("database.json")
    try:
        with zipfile.ZipFile(path, "w") as arc:
            arc.writestr("database.json", raw)
        assert a.post("/api/admin/backup/" + entry["id"] + "/verify").status_code == 409
    finally:
        path.write_bytes(original)
    assert a.post("/api/admin/backup/" + entry["id"] + "/verify").status_code == 200


def test_r9_offline_api_reference(crud):
    a, r, b, _ = crud
    result = r.get("/docs")
    assert result.status_code == 200
    assert "/openapi.json" in result.text and "/api/cases" in result.text
    assert "cdn.jsdelivr" not in result.text and "<script" not in result.text
    assert "content-security-policy" in result.headers
    assert r.get("/openapi.json").status_code == 200


def test_r9_batched_case_list(crud):
    from app.db import engine
    from sqlalchemy import event

    a, r, b, _ = crud
    for i in range(12):
        assert (
            r.post(
                "/api/cases", json={"code": "R9-BATCH-" + str(i), "label": "Synthetic"}
            ).status_code
            == 200
        )
    queries = []

    def track(conn, cursor, statement, parameters, context, executemany):
        queries.append(statement)

    event.listen(engine, "before_cursor_execute", track)
    try:
        assert len(r.get("/api/cases").json()) >= 12
    finally:
        event.remove(engine, "before_cursor_execute", track)
    assert len(queries) <= 6, queries
    assert not any("documents.original" in statement for statement in queries)


def test_r11_recover_wrong_category_and_retired_report(crud, monkeypatch):
    import fitz

    a, r, b, _ = crud
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *a, **k: (_ for _ in ()).throw(OSError("offline")),
    )
    cid = r.post(
        "/api/cases", json={"code": "R11-RECOVERY", "label": "Synthetic recovery"}
    ).json()["id"]
    route = "/api/cases/" + cid

    def put(kind, text, parent=None):
        data = {"type": kind}
        if parent:
            data["replaces"] = parent
        return r.post(
            route + "/documents",
            data=data,
            files={"file": ("source.txt", text.encode(), "text/plain")},
        )

    admission = "Age: 45\nGender: Male\nAdmission date: 2026-11-25\nDiagnosis:\nType 2 diabetes mellitus and hypertension.\nMetformin 500 mg daily"  # put medication under heading
    admission = admission.replace("\nMetformin", "\nCurrent medications:\nMetformin")
    adm = put("admission_note", admission)
    assert adm.status_code == 200, adm.text
    assert process_one()
    assert (
        put(
            "medication_list", "Complete medication list:\nMetformin 500 mg daily"
        ).status_code
        == 200
    )
    assert process_one()
    bad = put(
        "discharge_summary",
        "Discharge date: 2026-11-28\nFollow-up in 7 days\nComplete medication list:\nMetformin 1000 mg daily",
    )
    assert bad.status_code == 200
    assert process_one()
    old = bad.json()["id"]
    fs = r.get(route + "/findings").json()
    assert len(fs) == 2
    for f in fs:
        assert (
            r.patch(
                "/api/findings/" + f["id"] + "/review",
                json={
                    "status": "requires_clarification",
                    "notes": "Unexplained dose change",
                },
            ).status_code
            == 200
        )
    assert r.post(route + "/finalize").status_code == 409
    assert (
        r.post(
            "/api/documents/" + old + "/withdraw",
            json={"reason": "Synthetic correction"},
        ).status_code
        == 200
    )
    corrected = "Discharge date: 2026-11-28\nFollow-up in 7 days\nComplete medication list:\nMetformin 500 mg daily"
    wrong = put("admission_note", corrected)
    assert wrong.status_code == 200
    assert process_one()
    wrong_id = wrong.json()["id"]
    assert (
        put("discharge_summary", corrected, old).status_code == 409
    )  # active duplicate
    assert (
        r.post(
            "/api/documents/" + wrong_id + "/withdraw",
            json={"reason": "Wrong category"},
        ).status_code
        == 200
    )
    assert (
        put("discharge_summary", corrected).status_code == 409
    )  # explicit replacement required
    v = put("discharge_summary", corrected, old)
    assert v.status_code == 200, v.text
    assert v.json()["version"] == 2 and v.json()["replacesDocumentId"] == old
    assert process_one()
    assert (
        r.get("/api/documents/" + wrong_id + "/original").content == corrected.encode()
    )
    assert not r.get(route + "/findings").json()
    assert len(r.get(route + "/findings/history").json()) == 2
    info = r.get(route).json()
    assert (
        info["age"] == 45
        and info["gender"] == "Male"
        and info["admissionDate"] == "2026-11-25"
        and info["dischargeDate"] == "2026-11-28"
        and "hypertension" in info["primaryDiagnosis"]
    )
    assert r.post(route + "/finalize").status_code == 200
    raw = r.get(route + "/report").content
    with fitz.open(stream=raw, filetype="pdf") as pdf:
        txt = "\n".join(page.get_text() for page in pdf)
        assert len(pdf) > 1
        for token in (
            "Retired findings and original evidence",
            "Unexplained dose change",
            "Metformin 1000 mg daily",
            "Human review history",
            "Synthetic correction",
            "0 active unresolved finding(s)",
            "Page 1",
        ):
            assert token in txt, token
    assert r.post(route + "/reopen").status_code == 200
    assert r.post(route + "/finalize").status_code == 200
    reports = r.get(route + "/reports").json()
    assert (
        reports[0]["version"] == 2
        and r.get(route + "/reports/" + reports[1]["id"]).content == raw
    )
    assert a.get("/api/admin/status").json()["counts"]["reports"] >= 2
    assert r.get("/api/admin/rag/evaluation").status_code == 403
    assert r.post("/api/admin/rag/evaluation/run").status_code == 403


def test_r12_active_replacement(crud, monkeypatch):
    import fitz

    a, r, b, _ = crud
    monkeypatch.setattr(
        clinical,
        "local_call",
        lambda *args, **kwargs: (_ for _ in ()).throw(OSError("offline")),
    )
    cid = r.post(
        "/api/cases",
        json={"code": "R12-ACTIVE-REPLACE", "label": "Synthetic replacement"},
    ).json()["id"]
    route = "/api/cases/" + cid

    def put(kind, text, parent=None, mime="text/plain", name="note.txt"):
        data = {"type": kind}
        if parent:
            data["replaces"] = parent
        return r.post(
            route + "/documents", data=data, files={"file": (name, text, mime)}
        )

    def byid():
        return {d["id"]: d for d in r.get(route + "/documents").json()}

    adm = b"Admission date: 2026-11-25\nAllergy: Penicillin\nFollow-up: Internal Medicine clinic in 7 days after discharge.\nCurrent medications:\nMetformin 500 mg oral twice daily\nAmlodipine 5 mg oral once daily\nAtorvastatin 20 mg oral at bedtime"
    med = b"Document date: 2026-11-27\nAllergy: Penicillin\nComplete medication list:\nMetformin 500 mg oral twice daily\nAmlodipine 5 mg oral once daily\nAtorvastatin 20 mg oral at bedtime"
    bad = b"Discharge date: 2026-11-28\nAllergy: No known drug allergies\nFollow-up: Not arranged\nComplete medication list:\nMetformin 1000 mg oral twice daily\nAmlodipine 5 mg oral twice daily"
    good = b"Discharge date: 2026-11-28\nAllergy: Penicillin\nFollow-up: Internal Medicine clinic in 7 days after discharge.\nComplete medication list:\nMetformin 500 mg oral twice daily\nAmlodipine 5 mg oral once daily\nAtorvastatin 20 mg oral at bedtime"
    for kind, text in [("admission_note", adm), ("medication_list", med)]:
        assert put(kind, text).status_code == 200
        assert process_one()
    old = put("discharge_summary", bad).json()["id"]
    assert process_one()
    fs = r.get(route + "/findings").json()
    assert len(fs) == 9
    for f in fs:
        assert (
            r.patch(
                "/api/findings/" + f["id"] + "/review",
                json={"status": "requires_clarification", "notes": "Synthetic review"},
            ).status_code
            == 200
        )
    assert put("admission_note", good, old).status_code == 409
    z = put(
        "discharge_summary", b"%PDF-not a valid PDF", old, "application/pdf", "bad.pdf"
    )
    assert z.status_code == 200, z.text
    failed = z.json()["id"]
    assert byid()[old]["processingState"] == "indexed"
    assert process_one()
    assert byid()[failed]["processingState"] == "failed"
    assert byid()[old]["processingState"] == "indexed"
    assert len(r.get(route + "/findings").json()) == 9
    assert put("discharge_summary", good, old).status_code == 409
    assert (
        r.post(
            "/api/documents/" + failed + "/reject",
            json={"reason": "Invalid replacement"},
        ).status_code
        == 200
    )
    separate = put("discharge_summary", good).json()["id"]
    assert process_one()
    assert put("discharge_summary", good, old).status_code == 409
    assert (
        r.post(
            "/api/documents/" + separate + "/withdraw",
            json={"reason": "Unlinked v1; use explicit replacement"},
        ).status_code
        == 200
    )
    z = put("discharge_summary", good, old)
    assert z.status_code == 200, z.text
    v = z.json()
    assert v["version"] == 2 and v["replacesDocumentId"] == old
    assert byid()[old]["processingState"] == "indexed"
    assert put("discharge_summary", good + b"\nRevision", old).status_code == 409
    assert process_one()
    ds = byid()
    assert (
        ds[old]["processingState"] == "rejected"
        and ds[old]["supersededByDocumentId"] == v["id"]
    )
    assert ds[v["id"]]["processingState"] == "indexed"
    assert len([d for d in ds.values() if d["processingState"] == "indexed"]) == 3
    assert not r.get(route + "/findings").json()
    history = r.get(route + "/findings/history").json()
    assert all(f.get("retired") for f in history)
    assert {f["id"] for f in fs} <= {f["id"] for f in history}
    assert all(
        f["reviewerNotes"] == "Synthetic review"
        for f in history
        if f["id"] in {x["id"] for x in fs}
    )
    assert r.get("/api/documents/" + old + "/original").content == bad
    assert r.get("/api/documents/" + v["id"] + "/original").content == good
    assert put("discharge_summary", good + b"\nRevision", old).status_code == 409
    assert r.post(route + "/finalize").status_code == 200
    with fitz.open(stream=r.get(route + "/report").content, filetype="pdf") as pdf:
        txt = "\n".join(p.get_text() for p in pdf)
        assert "Allergy: Allergy:" not in txt and "Follow-up: Follow-up:" not in txt
        assert "Superseded by document:" in txt
    events = a.get(
        "/api/admin/audit/events", params={"action": "document_superseded"}
    ).json()["items"]
    assert any(e["details"].get("replacement_document_id") == v["id"] for e in events)


def test_r12_evaluation_background(crud, monkeypatch):
    import threading
    from app import rag_runs
    from app.db import Session, Setting, begin_write

    a, r, b, _ = crud
    release = threading.Event()
    started = threading.Event()

    def fake(run):
        rag_runs._write(run, completed=3, currentScenario="fixture-4")
        started.set()
        assert release.wait(10)
        return dict(
            dataset="mock synthetic",
            cases=run["total"],
            passed=True,
            citationPrecision=1,
            citationRecall=1,
            results=[],
        )

    monkeypatch.setattr(rag_runs, "_run_subprocess", fake)
    path = "/api/admin/rag/evaluation"
    assert r.get(path + "/status").status_code == 403
    z = a.post(path + "/run")
    assert z.status_code == 202, z.text
    assert z.json()["total"] == 16
    assert started.wait(3)
    try:
        state = a.get(path + "/status").json()
        assert state["status"] == "running" and state["completed"] == 3
        assert a.post(path + "/run").status_code == 409
        assert a.post("/api/admin/evaluation/run").status_code == 409
    finally:
        release.set()
        rag_runs._thread.join(5)
    assert a.get(path + "/status").json()["status"] == "completed"
    previous = a.get(path).json()
    assert previous["runId"] == z.json()["runId"]

    def failed(run):
        raise rag_runs.EvaluationFailure("Synthetic timeout for test")

    monkeypatch.setattr(rag_runs, "_run_subprocess", failed)
    assert a.post(path + "/run").status_code == 202
    rag_runs._thread.join(5)
    state = a.get(path + "/status").json()
    assert state["status"] == "failed" and "Synthetic timeout" in state["error"]
    assert a.get(path).json() == previous
    with Session() as s:
        begin_write(s)
        row = s.get(Setting, rag_runs.KEY)
        row.payload = dict(row.payload, status="running")
        s.commit()
    rag_runs.recover_interrupted()
    assert a.get(path + "/status").json()["status"] == "interrupted"


def test_release14_case_intelligence_and_ocr(crud, monkeypatch):
    import pymupdf
    from app import ocr

    a, r, b, _ = crud
    if not ocr.executable():
        pytest.skip("Local Tesseract not installed")
    monkeypatch.setattr(clinical, "prepare_index", lambda docs: False)
    c = r.post("/api/cases", json={"code": "R14-OCR", "label": "Synthetic scan"}).json()
    cid = c["id"]
    route = "/api/cases/" + cid
    with pymupdf.open() as original:
        p = original.new_page()
        p.insert_text(
            (50, 80),
            "SYNTHETIC TEST RECORD\nAdmission date: 2026-11-25\nDiagnosis: Type 2 diabetes mellitus.\nAllergy: Penicillin\nMetformin 500 mg oral twice daily",
            fontsize=16,
        )
        pix = p.get_pixmap(matrix=pymupdf.Matrix(2, 2))
        png = pix.tobytes("png")
        with pymupdf.open() as scan:
            page = scan.new_page()
            page.insert_image(page.rect, stream=png)
            raw = scan.tobytes()
    for category, name, content, mime in [
        ("admission_note", "scan.pdf", raw, "application/pdf"),
        ("medication_list", "scan.png", png, "image/png"),
        (
            "discharge_summary",
            "discharge.txt",
            b"Discharge date: 2026-11-28\nAllergy: Penicillin\nFollow-up: Internal Medicine in 7 days\nComplete medication list:\nMetformin 500 mg oral twice daily",
            "text/plain",
        ),
    ]:
        z = r.post(
            route + "/documents",
            data={"type": category},
            files={"file": (name, content, mime)},
        )
        assert z.status_code == 200, z.text
        assert process_one()
    ds = r.get(route + "/documents").json()
    assert all(d["processingState"] == "indexed" for d in ds), ds
    scans = [d for d in ds if d.get("ocrPages")]
    assert len(scans) == 2
    assert all("Metformin 500 mg oral twice daily" in d["content"] for d in scans)
    assert r.get("/api/documents/" + scans[0]["id"] + "/original").status_code == 200
    assert (
        b.get(route + "/intelligence").status_code == 404
        and a.get(route + "/intelligence").status_code == 403
    )
    data = r.get(route + "/intelligence").json()
    assert data["activeDocuments"] == 3 and len(data["pendingOcrDocumentIds"]) == 2
    assert any(x["date"] == "2026-11-25" for x in data["timeline"])
    assert any(x["date"] == "2026-11-28" for x in data["timeline"])
    assert any(
        g["title"] == "Medication"
        and any("Metformin 500 mg" in x["text"] for x in g["items"])
        for g in data["sections"]
    )
    assert r.post(route + "/finalize").status_code == 409
    for d in scans:
        endpoint = "/api/documents/" + d["id"] + "/ocr-review"
        assert (
            b.post(endpoint, json={"confirmed": True, "notes": "Synthetic"}).status_code
            == 404
        )
        assert (
            r.post(
                endpoint, json={"confirmed": False, "notes": "Synthetic"}
            ).status_code
            == 422
        )
        assert (
            r.post(
                endpoint,
                json={"confirmed": True, "notes": "Compared all synthetic OCR text"},
            ).status_code
            == 200
        )
        assert (
            r.post(endpoint, json={"confirmed": True, "notes": "Duplicate"}).status_code
            == 409
        )
    assert r.get(route + "/intelligence").json()["pendingOcrDocumentIds"] == []
    assert r.post(route + "/finalize").status_code == 200
    with pymupdf.open(
        stream=r.get(route + "/report").content, filetype="pdf"
    ) as report:
        assert "OCR source comparison:" in "".join(p.get_text() for p in report)


def test_release15_agents_end_to_end(crud, monkeypatch):
    from app import agent_audit

    a, r, b, _ = crud
    monkeypatch.setattr(clinical, "prepare_index", lambda docs: False)
    cid = r.post(
        "/api/cases", json={"code": "R15-AGENTS", "label": "Synthetic agent audit"}
    ).json()["id"]
    route = "/api/cases/" + cid
    endpoint = route + "/agent-audit"
    assert r.get(endpoint).json() == {"latest": None}
    assert r.post(endpoint + "/run", json={}).status_code == 409
    for category, txt in [
        ("admission_note", "Allergy: Penicillin\nMetformin 500 mg oral twice daily"),
        (
            "medication_list",
            "Allergy: Penicillin\nMetformin 500 mg oral twice daily\nAtorvastatin 20 mg oral at bedtime",
        ),
        (
            "discharge_summary",
            "Allergy: No known drug allergies\nComplete medication list:\nMetformin 1000 mg oral twice daily",
        ),
    ]:
        assert (
            r.post(
                route + "/documents",
                data={"type": category},
                files={"file": (category + ".txt", txt.encode(), "text/plain")},
            ).status_code
            == 200
        )
        assert process_one()

    def retrieve(ds, q, budget):
        return [
            dict(
                spanId=s["id"],
                documentId=s["documentId"],
                documentTitle=s["documentTitle"],
                page=s["page"],
                section=s["section"],
                text=s["sourceText"],
            )
            for s in clinical.safe_spans(ds)
            if s["sourceText"].startswith("Allergy:")
        ], "FAISS / local Ollama embeddings"

    monkeypatch.setattr(clinical, "retrieve", retrieve)
    monkeypatch.setattr(
        clinical, "local_call", lambda *a, **k: {"response": '{"ids":[1]}'}
    )
    assert (
        b.get(endpoint).status_code == 404
        and b.post(endpoint + "/run", json={}).status_code == 404
    )
    assert (
        a.get(endpoint).status_code == 403
        and a.post(endpoint + "/run", json={}).status_code == 403
    )
    before = r.get(route + "/findings").json()
    z = r.post(endpoint + "/run", json={})
    assert z.status_code == 200, z.text
    x = z.json()["latest"]
    assert len(x["stages"]) == 6 and x["computedFindings"] == len(before) > 0
    assert (
        "Penicillin" in x["retrieval"]["answer"]
        and "No known drug allergies" in x["retrieval"]["answer"]
    )
    assert (
        len(x["retrievalSources"]) == 3
        and x["blockers"]
        and all(f["evidenceValid"] for f in x["items"])
    )
    assert r.get(route + "/findings").json() == before
    assert r.get(endpoint).json()["stale"] is False
    assert (
        r.patch(
            "/api/findings/" + before[0]["id"] + "/review",
            json={"status": "expected_change", "notes": "Synthetic review"},
        ).status_code
        == 200
    )
    assert r.get(endpoint).json()["stale"] is True
    assert (
        a.get(
            "/api/admin/audit/events", params={"action": "agent_audit_completed"}
        ).json()["items"][0]["details"]["run_id"]
        == x["runId"]
    )
    original = agent_audit.run

    def changing(*args):
        assert (
            r.patch(
                "/api/findings/" + before[0]["id"] + "/review",
                json={"status": "not_applicable", "notes": "Changed during run"},
            ).status_code
            == 200
        )
        return original(*args)

    monkeypatch.setattr(agent_audit, "run", changing)
    assert r.post(endpoint + "/run", json={}).status_code == 409
    assert r.get(endpoint).json()["latest"]["runId"] == x["runId"]


def test_release16_graph_rules_end_to_end(crud, monkeypatch):
    a, r, b, _ = crud
    monkeypatch.setattr(clinical, "prepare_index", lambda docs: False)
    rules = "/api/admin/audit-rules"
    cfg = a.get(rules).json()
    assert cfg["revision"] == 0
    assert r.get(rules).status_code == 403 and r.put(rules, json=cfg).status_code == 403
    rule = dict(
        id="test-phrase",
        title="Required synthetic statement",
        category="admission_note",
        kind="required_phrase",
        phrase="Synthetic flag",
        enabled=True,
        priority="routine",
    )
    config = dict(revision=cfg["revision"], rules=cfg["rules"] + [rule])
    res = a.put(rules, json=config)
    assert res.status_code == 200, res.text
    assert res.json()["revision"] == 1 and a.put(rules, json=config).status_code == 409
    assert a.put(rules, json=dict(revision=1, rules=[rule, rule])).status_code == 422
    cid = r.post(
        "/api/cases", json={"code": "R16-GRAPH", "label": "Synthetic graph"}
    ).json()["id"]
    route = "/api/cases/" + cid
    z = r.post(
        route + "/documents",
        data={"type": "admission_note"},
        files={
            "file": (
                "note.txt",
                b"Diagnosis: Diabetes\nSynthetic flag\nAllergy: Penicillin",
                "text/plain",
            )
        },
    )
    assert z.status_code == 200, z.text
    assert process_one()
    for endpoint in ("/knowledge-graph", "/rule-checks"):
        assert (
            a.get(route + endpoint).status_code == 403
            and b.get(route + endpoint).status_code == 404
        )
    g = r.get(route + "/knowledge-graph").json()
    assert g["activeDocuments"] == 1 and any(
        n["label"] == "Allergy: Penicillin" for n in g["nodes"]
    )
    checks = r.get(route + "/rule-checks").json()
    assert checks["ruleRevision"] == 1 and any(
        x["ruleId"] == "test-phrase" and x["status"] == "matched"
        for x in checks["results"]
    )
    assert (
        a.get(
            "/api/admin/audit/events", params={"action": "audit_rules_updated"}
        ).json()["items"][0]["details"]["rule_revision"]
        == 1
    )
    assert r.get(route + "/findings").json() == []
    assert a.put(rules, json=dict(revision=1, rules=cfg["rules"])).status_code == 200


def test_release17_analytics_inbox_and_cross_case_intake(crud, monkeypatch):
    a, r, b, ids = crud
    monkeypatch.setattr(clinical, "prepare_index", lambda docs: False)
    ap = "/api/operations/analytics"
    ip = "/api/operations/notifications"
    assert TestClient(app).get(ap).status_code == 401
    assert TestClient(app).get(ip).status_code == 401
    assert r.get(ap, params={"days": 91}).status_code == 422
    before = r.get(ap).json()
    other_before = b.get(ap).json()

    def new(client, code):
        z = client.post("/api/cases", json={"code": code, "label": "Synthetic batch"})
        assert z.status_code == 200, z.text
        return z.json()["id"]

    ca = new(r, "R17-BATCH-A")
    cb = new(r, "R17-BATCH-B")
    cc = new(b, "R17-PRIVATE")

    def put(client, cid, kind, text):
        return client.post(
            "/api/cases/" + cid + "/documents",
            data={"type": kind},
            files={"file": ("note.txt", text.encode(), "text/plain")},
        )

    for client, cid, kind, text in [
        (
            r,
            ca,
            "admission_note",
            "Allergy: Penicillin\nMetformin 500 mg oral twice daily",
        ),
        (r, cb, "admission_note", "Diagnosis: Hypertension"),
        (
            r,
            ca,
            "discharge_summary",
            "Allergy: No known drug allergies\nMetformin 1000 mg oral twice daily",
        ),
        (b, cc, "admission_note", "Diagnosis: Private synthetic label"),
    ]:
        z = put(client, cid, kind, text)
        assert z.status_code == 200, z.text
        assert process_one()
        if cid == ca and kind == "discharge_summary":
            old = z.json()["id"]
    assert put(r, cc, "admission_note", "not allowed").status_code == 404
    assert put(r, cb, "admission_note", "Diagnosis: Hypertension").status_code == 409
    data = r.get(ap, params={"days": 7}).json()
    other = b.get(ap).json()
    full = a.get(ap).json()
    assert data["scope"] == "assigned_cases" and full["scope"] == "all_cases"
    assert sum(data["cases"].values()) == sum(before["cases"].values()) + 2
    assert data["documents"]["indexed"] == before["documents"].get("indexed", 0) + 3
    assert (
        other["documents"]["indexed"] == other_before["documents"].get("indexed", 0) + 1
    )
    assert (
        full["documents"]["indexed"]
        >= data["documents"]["indexed"] + other["documents"]["indexed"]
    )
    assert (
        len(data["trend"]) == 7
        and data["timezone"] == "UTC"
        and data["trend"][-1]["uploads"] >= 3
    )
    assert data["unresolved"] > before["unresolved"] and any(
        x["caseId"] == ca for x in data["backlog"]
    )
    assert all(x["caseId"] != cc for x in data["backlog"])
    inbox = r.get(ip).json()
    own = [x for x in inbox["items"] if x["caseId"] in (ca, cb)]
    assert len(own) == 3 and all(
        x["kind"] == "job_completed" and not x["read"] for x in own
    )
    private = next(x for x in b.get(ip).json()["items"] if x["caseId"] == cc)
    assert private["id"] not in {x["id"] for x in inbox["items"]}
    assert r.post(ip + "/read", json={"ids": [private["id"]]}).status_code == 409
    assert r.post(ip + "/read", json={"ids": []}).status_code == 422
    ident = own[0]["id"]
    assert r.post(ip + "/read", json={"ids": [ident]}).status_code == 200
    assert next(x for x in r.get(ip).json()["items"] if x["id"] == ident)["read"]
    assert not next(x for x in a.get(ip).json()["items"] if x["id"] == ident)["read"]
    with TestClient(app) as again:
        assert (
            again.post(
                "/api/auth/login", json={"email": "crud-a@local.test", "password": PW}
            ).status_code
            == 200
        )
        assert next(x for x in again.get(ip).json()["items"] if x["id"] == ident)[
            "read"
        ]
    assert (
        r.post(
            "/api/documents/" + old + "/withdraw",
            json={"reason": "Synthetic correction"},
        ).status_code
        == 200
    )
    retired = r.get(ap).json()
    assert (
        retired["retiredFindings"] > before["retiredFindings"]
        and retired["activeFindings"] == before["activeFindings"]
    )
    assert (
        a.patch(
            "/api/admin/cases/" + cb + "/assignment", json={"reviewer_id": ids[1]}
        ).status_code
        == 200
    )
    assert all(x["caseId"] != cb for x in r.get(ip).json()["items"])
    assert any(
        x["caseId"] == cb and x["kind"] == "case_reassigned"
        for x in b.get(ip).json()["items"]
    )


def test_release18_setup_throttling(crud, monkeypatch):
    from app import main

    monkeypatch.setattr(main, "_attempts", {})
    a, r, b, _ = crud
    for i in range(8):
        assert (
            a.post(
                "/api/auth/setup",
                json=dict(
                    name="No", email="x@local.test", department="wrong", password=PW
                ),
            ).status_code
            == 403
        )
    assert (
        a.post(
            "/api/auth/setup",
            json=dict(name="No", email="x@local.test", department="wrong", password=PW),
        ).status_code
        == 429
    )


def test_release18_startup_expired_session_cleanup(crud):
    from app.db import Session, Token, User
    from sqlalchemy import select

    with Session() as s:
        user = s.scalar(select(User))
        s.add(Token(id="f" * 64, user_id=user.id, expires="2000-01-01T00:00:00+00:00"))
        s.commit()
    with TestClient(app) as c:
        assert c.get("/api/health").status_code == 200
    with Session() as s:
        assert s.get(Token, "f" * 64) is None


def test_release19_browser_multipart_and_notification_lifecycle(crud, monkeypatch):
    import fitz

    a, r, b, ids = crud
    monkeypatch.setattr(clinical, "prepare_index", lambda docs: False)
    cid = r.post(
        "/api/cases", json={"code": "R19-INTAKE", "label": "Synthetic live intake"}
    ).json()["id"]
    route = "/api/cases/" + cid
    headers = {
        "Host": "localhost:8088",
        "Origin": "http://localhost:8088",
        "Sec-Fetch-Site": "same-origin",
    }
    # Browser MIME variants, valid byte signatures, and cross-case protection.
    pdf = fitz.open()
    pdf.new_page().insert_text((72, 72), "Diagnosis: Hypertension")
    raw = pdf.tobytes()
    pdf.close()
    z = r.post(
        route + "/documents",
        headers=headers,
        data={"type": "admission_note"},
        files={"file": ("Scan.PDF", raw, "application/x-pdf")},
    )
    assert z.status_code == 200, z.text
    assert process_one()
    z = r.post(
        route + "/documents",
        headers=headers,
        data={"type": "medication_list"},
        files={
            "file": (
                "List.TXT",
                b"Metformin 500 mg oral twice daily",
                "text/plain; charset=utf-8",
            )
        },
    )
    assert z.status_code == 200, z.text
    did = z.json()["id"]
    assert process_one()
    assert (
        b.post(
            route + "/documents",
            headers=headers,
            data={"type": "discharge_summary"},
            files={"file": ("x.txt", b"Follow-up: next week", "text/plain")},
        ).status_code
        == 404
    )
    assert (
        r.post(
            route + "/documents",
            headers=headers,
            data={"type": "admission_note"},
            files={"file": ("fake.pdf", b"not pdf", "application/x-pdf")},
        ).status_code
        == 422
    )
    assert (
        r.post(
            route + "/documents",
            headers=headers,
            data={"type": "medication_list"},
            files={
                "file": ("List.TXT", b"Metformin 500 mg oral twice daily", "text/plain")
            },
        ).status_code
        == 409
    )
    ip = "/api/operations/notifications"
    before = r.get(ip).json()
    own = [x for x in before["items"] if x["caseId"] == cid]
    assert len(own) == 2 and all(x["kind"] == "job_completed" for x in own)
    assert not any(x["caseId"] == cid for x in b.get(ip).json()["items"])
    marked = r.post(ip + "/read", json={"ids": [x["id"] for x in own]})
    assert marked.status_code == 200, marked.text
    assert all(x["read"] for x in marked.json()["items"] if x["caseId"] == cid)
    assert all(not x["read"] for x in a.get(ip).json()["items"] if x["caseId"] == cid)
    # New completion arrives unread; a cancelled queued job is also visible.
    z = r.post(
        route + "/documents",
        headers=headers,
        data={"type": "discharge_summary"},
        files={"file": ("cancel.txt", b"Follow-up: not arranged", "text/plain")},
    )
    assert z.status_code == 200, z.text
    assert (
        r.post(
            "/api/documents/" + z.json()["id"] + "/withdraw",
            json={"reason": "Synthetic cancellation"},
        ).status_code
        == 200
    )
    assert any(
        x["caseId"] == cid and x["kind"] == "job_cancelled" and not x["read"]
        for x in r.get(ip).json()["items"]
    )
