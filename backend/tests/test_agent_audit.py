from types import SimpleNamespace
from app import clinical, agent_audit
from app.clinical_nlp import extract_pages


def make(id, category, text, state="indexed"):
    return dict(
        extract_pages(
            SimpleNamespace(
                id=id,
                filename=id + ".txt",
                payload={"id": id, "caseId": "case", "type": category},
            ),
            [text],
        ),
        processingState=state,
    )


def test_agent_verification_rejects_invalid_citation_and_excludes_history(monkeypatch):
    docs = [
        make("a", "admission_note", "Allergy: Penicillin"),
        make("m", "medication_list", "Metformin 500 mg oral twice daily"),
        make("b", "discharge_summary", "Allergy: Penicillin"),
        make(
            "old", "discharge_summary", "Metformin 9000 mg oral twice daily", "rejected"
        ),
    ]
    fs = clinical.compare(
        "case", [d for d in docs if d["processingState"] == "indexed"]
    )
    monkeypatch.setattr(
        clinical,
        "answer",
        lambda *a: {
            "answer": "Invalid quote",
            "citations": [{"spanId": "invented", "citationNumber": 1}],
            "isAbstention": False,
            "retrievalMode": "FAISS",
            "modelName": "test",
        },
    )
    x = agent_audit.run("case", docs, fs, "Patient drug allergies")
    assert (
        x["activeDocuments"] == 3
        and x["retrieval"]["isAbstention"]
        and not x["retrievalSources"]
    )
    assert x["stages"][3]["status"] == "warning" and "9000 mg" not in str(x)
    assert any("Evidence verification failed" in b for b in x["blockers"])
