import pytest
from types import SimpleNamespace
from app.clinical_nlp import extract_pages
from app.knowledge_rules import graph, evaluate, RuleSet, Rule, default_rules


def doc(id, cat, text, state="indexed", **kw):
    return dict(
        extract_pages(
            SimpleNamespace(
                id=id,
                filename=id + ".txt",
                payload={"id": id, "caseId": "case", "type": cat, "title": id + ".txt"},
            ),
            [text],
        ),
        processingState=state,
        **kw,
    )


def test_graph_source_relationships_conflicts_and_exclusion():
    docs = [
        doc(
            "a",
            "admission_note",
            "Diagnosis: Diabetes\nAllergy: Penicillin\nMetformin 500 mg oral twice daily",
        ),
        doc(
            "b",
            "medication_list",
            "Allergy: Penicillin\nMetformin 500 mg oral twice daily",
        ),
        doc(
            "c",
            "discharge_summary",
            "Allergy: No known drug allergies\nMetformin 1000 mg oral twice daily",
        ),
        doc(
            "old", "discharge_summary", "Metformin 9000 mg oral twice daily", "rejected"
        ),
    ]
    g = graph(docs)
    assert g["activeDocuments"] == 3 and "9000 mg" not in str(g)
    nodes = [n for n in g["nodes"] if n["kind"] == "statement"]
    assert any("1000 mg" in n["label"] for n in nodes)
    n = next(n for n in nodes if n["label"] == "Allergy: Penicillin")
    assert len(n["sources"]) == 2
    assert {e["source"] for e in g["edges"] if e["target"] == n["id"]} == {
        "doc:a",
        "doc:b",
    }
    assert all(s["sourceText"] == n["label"] for s in n["sources"])
    with pytest.raises(ValueError):
        graph([docs[0], dict(docs[1], caseId="different")])


def test_rules_not_applicable_and_ocr_and_exact_phrase():
    docs = [
        doc("a", "admission_note", "Diagnosis: Diabetes"),
        doc(
            "b",
            "discharge_summary",
            "Allergy: Penicillin\nFollow-up: Not arranged",
            ocrPages=[{"page": 1}],
        ),
        doc("old", "medication_list", "Metformin 500 mg oral twice daily", "rejected"),
    ]
    rules = default_rules() + [
        Rule(
            id="phrase",
            title="Phrase",
            category="discharge_summary",
            kind="required_phrase",
            phrase="internal medicine",
        ),
        Rule(
            id="missing",
            title="Missing",
            category="medication_list",
            kind="required_section",
            section="Medication",
        ),
        Rule(
            id="disabled",
            title="Disabled",
            category="admission_note",
            kind="required_document",
            enabled=False,
        ),
    ]
    result = evaluate(docs, RuleSet(revision=2, rules=rules))
    by = {r["ruleId"]: r for r in result["results"]}
    assert (
        by["admission-diagnosis"]["status"] == "matched"
        and by["discharge-allergy"]["status"] == "attention"
    )
    assert (
        by["discharge-followup"]["sources"][0]["sourceText"]
        == "Follow-up: Not arranged"
    )
    assert (
        by["medication-document"]["status"] == "attention"
        and by["missing"]["status"] == "not_applicable"
    )
    assert (
        by["phrase"]["status"] == "attention"
        and not by["phrase"]["sources"]
        and "disabled" not in by
    )
    assert result["ruleRevision"] == 2
    with pytest.raises(ValueError):
        RuleSet(revision=0, rules=[rules[0], rules[0]])
    with pytest.raises(ValueError):
        Rule(
            id="bad",
            title="Bad",
            category="admission_note",
            kind="required_document",
            phrase="x",
        )
