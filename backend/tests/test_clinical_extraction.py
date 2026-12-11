from types import SimpleNamespace
import fitz
import pytest
from app.clinical import extract, compare
from app.evaluate import document, load, signature, evaluate
from collections import Counter


@pytest.mark.parametrize(
    "case", load("release6_cases.json"), ids=lambda x: x["id"] + "-" + x["scenario"]
)
def test_case_category_regression(case):
    docs = [
        document(f"{case['id']}-{i}", d["type"], d["text"])
        for i, d in enumerate(case["documents"])
    ]
    findings = compare(case["id"], docs)
    assert {f["category"] for f in findings} == set(case["expected_categories"])
    by_id = {d["spans"][0]["documentId"]: d for d in docs if d["spans"]}
    for finding in findings:
        assert (
            finding["caseId"] == case["id"]
            and finding["reviewStatus"] == "unreviewed"
            and finding["ruleId"].endswith("-v4")
        )
        for k in ["admissionEvidence", "dischargeEvidence"]:
            span = finding[k]
            d = by_id[span["documentId"]]
            assert span in d["spans"]
            assert (
                d["content"][span["startOffset"] : span["endOffset"]]
                == span["sourceText"]
            )


@pytest.mark.parametrize(
    "row", load("release6_extraction.json"), ids=lambda x: x["text"].replace("\n", " ")
)
def test_annotated_extraction(row):
    d = document("extraction", "admission_note", row["text"])
    assert Counter(signature(f) for f in d["facts"]) == Counter(
        signature(f) for f in row["expected"]
    )


def test_original_pdf_pages_and_offsets():
    pdf = fitz.open()
    pdf.new_page().insert_text((50, 50), "Drug A 5 mg daily")
    pdf.new_page().insert_text((50, 50), "Drug A 5 mg daily; Drug B 10 mg BID")
    raw = pdf.tobytes()
    pdf.close()
    d = extract(
        SimpleNamespace(
            id="test-pdf",
            filename="original.pdf",
            mime="application/pdf",
            original=raw,
            payload={"type": "admission_note"},
        )
    )
    assert d["pageCount"] == 2 and len(d["facts"]) == 3
    assert [f["span"]["page"] for f in d["facts"]] == [1, 2, 2]
    assert len({s["id"] for s in d["spans"]}) == 3
    for span in d["spans"]:
        assert (
            d["content"][span["startOffset"] : span["endOffset"]] == span["sourceText"]
        )


def test_recorded_date_context_and_no_upload_date_guess():
    a = document("a", "admission_note", "Admission date: 2026-11-03\nDrug A 5 mg daily")
    b = document(
        "b",
        "discharge_summary",
        "Admission date: 2026-11-03\nDischarge date: 2026-11-01\nDrug A 10 mg daily\nFollow-up next week",
    )
    assert a["documentDate"] == "2026-11-03" and b["documentDate"] == "2026-11-01"
    assert "reversed" in compare("case", [b, a])[0]["description"]
    c = document("c", "discharge_summary", "Drug A 10 mg daily\nFollow-up next week")
    assert c["documentDate"] is None
    assert "not established" in compare("case", [a, c])[0]["description"]


def test_evaluation_counts():
    result = evaluate()
    assert result["cases"] == 50 and result["documents"] == 101
    assert all(x["pass"] for x in result["case_results"])
    assert all(x["pass"] for x in result["extraction_results"])
    assert result["rag_grounding"] is None
    assert result["source_id_integrity"] == 1
