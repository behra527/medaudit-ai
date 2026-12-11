from types import SimpleNamespace
from app.clinical_nlp import extract_pages
from app.case_intelligence import build_overview
from app.ocr import parse_tsv


def make(id, kind, text, state="indexed"):
    d = SimpleNamespace(
        id=id, filename=id + ".txt", payload={"id": id, "caseId": "case", "type": kind}
    )
    return dict(extract_pages(d, [text]), processingState=state)


def test_timeline_uses_only_active_exact_evidence():
    a = make(
        "a",
        "admission_note",
        "Admission date: 2026-11-25\nDiagnosis: Diabetes\nMetformin 500 mg oral twice daily",
    )
    b = make(
        "b",
        "discharge_summary",
        "Discharge date: 2026-11-28\nMetformin 1000 mg oral twice daily",
    )
    c = make("c", "medication_list", "Metformin 9000 mg oral twice daily", "rejected")
    d = make("d", "medication_list", "Allergy: Penicillin")
    r = build_overview([a, b, c, d])
    assert r["activeDocuments"] == 3
    text = str(r)
    assert "9000 mg" not in text and "500 mg" in text and "1000 mg" in text
    assert any(x["date"] is None and "Penicillin" in x["text"] for x in r["timeline"])
    assert all(
        s["sourceText"] == x["text"]
        for g in r["sections"]
        for x in g["items"]
        for s in x["sources"]
    )


def test_low_confidence_tsv():
    header = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
    text, meta = parse_tsv(
        header
        + "5\t1\t1\t1\t1\t1\t0\t0\t1\t1\t92\tMetformin\n5\t1\t1\t1\t1\t2\t0\t0\t1\t1\t61\t500mg\n"
    )
    assert (
        text == "Metformin 500mg"
        and meta["lowConfidenceLineCount"] == 1
        and meta["lowConfidenceLines"][0]["minimumWordConfidence"] == 61
    )
