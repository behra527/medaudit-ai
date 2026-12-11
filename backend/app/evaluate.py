"""Developer-authored synthetic regression metrics, not independent clinical validation."""

from types import SimpleNamespace
from collections import Counter
from pathlib import Path
from .clinical import extract, compare, RULE_VERSION
from .db import init, Session, Setting, now
import json

FIXTURES = Path(__file__).resolve().parents[1] / "evaluation"


def load(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def document(id, kind, text):
    return extract(
        SimpleNamespace(
            id=id,
            filename=id + ".txt",
            mime="text/plain",
            original=text.encode("utf-8"),
            payload={"type": kind},
        )
    )


def signature(f):
    keys = ["type", "name", "normalized", "status"]
    if f["type"] == "medication":
        keys += ["frequency", "context", "strength", "route"]
    elif f["type"] == "allergy":
        keys += ["context", "allergyState"]
    elif f["type"] == "follow-up":
        keys += ["followupState"]
    return tuple(f.get(k) for k in keys)


def scores(tp, fp, fn):
    p = tp / (tp + fp) if tp + fp else None
    r = tp / (tp + fn) if tp + fn else None
    return {
        "precision": p,
        "recall": r,
        "f1": 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None,
        "tp": tp,
        "fp": fp,
        "fn": fn,
    }


def evaluate():
    tp = fp = fn = 0
    resolved = total = 0
    details = []
    doc_count = 0
    cases = load("release6_cases.json")
    for case in cases:
        docs = [
            document(f"{case['id']}-{i}", d["type"], d["text"])
            for i, d in enumerate(case["documents"])
        ]
        doc_count += len(docs)
        expected = set(case["expected_categories"])
        found = compare(case["id"], docs)
        actual = {f["category"] for f in found}
        tp += len(expected & actual)
        fp += len(actual - expected)
        fn += len(expected - actual)
        valid = {s["id"]: (d, s) for d in docs for s in d["spans"]}
        for f in found:
            for k in ("admissionEvidence", "dischargeEvidence"):
                total += 1
                span = f[k]
                original = valid.get(span["id"])
                if original:
                    d, s = original
                    resolved += int(
                        span == s
                        and d["content"][s["startOffset"] : s["endOffset"]]
                        == s["sourceText"]
                    )
        details.append(
            {
                "id": case["id"],
                "scenario": case["scenario"],
                "expected": sorted(expected),
                "actual": sorted(actual),
                "pass": expected == actual,
            }
        )
    extraction = load("release6_extraction.json")
    etp = efp = efn = 0
    edetails = []
    for i, row in enumerate(extraction):
        d = document(f"E{i + 1}", "admission_note", row["text"])
        actual = Counter(signature(f) for f in d["facts"])
        expected = Counter(signature(f) for f in row["expected"])
        etp += sum((actual & expected).values())
        efp += sum((actual - expected).values())
        efn += sum((expected - actual).values())
        edetails.append(
            {
                "id": i + 1,
                "text": row["text"],
                "pass": actual == expected,
                "expected": [list(t) for t in expected.elements()],
                "actual": [list(t) for t in actual.elements()],
            }
        )
    disc = scores(tp, fp, fn)
    ext = scores(etp, efp, efn)
    return {
        "scope": "Developer-authored synthetic regression fixtures; no held-out or independently clinically validated data. Finding scores count category presence per case, not individual finding-level accuracy. Extraction scores count exact fact tuples on 30 separate snippets.",
        "date": now(),
        "cases": len(cases),
        "documents": doc_count,
        "rule_version": RULE_VERSION,
        "discrepancy_precision": disc["precision"],
        "discrepancy_recall": disc["recall"],
        "discrepancy_counts": disc,
        "source_id_integrity": resolved / total if total else None,
        "evidence_references_checked": total,
        "evidence_references_verified": resolved,
        "extraction_micro_f1": ext["f1"],
        "extraction_counts": ext,
        "extraction_snippets": len(extraction),
        "rag_grounding": None,
        "case_results": details,
        "extraction_results": edetails,
    }


def run():
    result = evaluate()
    init()
    with Session() as s:
        s.merge(Setting(id="evaluation", payload=result))
        s.commit()
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    run()
