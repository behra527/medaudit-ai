"""Small developer-authored synthetic smoke benchmark, not independent clinical validation.
Run from backend with local Ollama and FAISS installed: python -m scripts.evaluate_local_rag
"""

import os, tempfile, uuid, json, time, statistics, sys
from pathlib import Path
from dotenv import load_dotenv


def progress(completed, current=None):
    path = os.getenv("MEDAUDIT_EVAL_PROGRESS")
    if path:
        target = Path(path)
        tmp = target.with_suffix(".tmp")
        try:
            tmp.write_text(
                json.dumps(dict(completed=completed, currentScenario=current)),
                encoding="utf-8",
            )
            os.replace(tmp, target)
        except OSError:
            pass  # Progress telemetry must not invalidate measured results.


load_dotenv()
with tempfile.TemporaryDirectory(prefix="medaudit-rag-eval-") as tmp:
    os.environ["MEDAUDIT_DATA"] = tmp
    os.environ["DATABASE_URL"] = "sqlite:///" + str(Path(tmp) / "eval.db")
    from app import clinical as c

    cases = json.loads(
        (
            Path(__file__).resolve().parents[1]
            / "evaluation"
            / "release7_rag_cases.json"
        ).read_text()
    )
    cases += json.loads(
        (
            Path(__file__).resolve().parents[1]
            / "evaluation"
            / "release11_rag_cases.json"
        ).read_text()
    )
    rows = []
    tp = fp = fn = 0
    safe_total = safe_pass = 0
    semantic_count = 0
    for item in cases:
        progress(len(rows), item["id"])
        did = str(uuid.uuid4())
        parts = [p[1] for p in item["passages"]]
        content = "\n".join(parts)
        spans = []
        offset = 0
        for i, (section, text) in enumerate(item["passages"]):
            spans.append(
                dict(
                    id=str(i),
                    documentId=did,
                    documentTitle="synthetic.txt",
                    page=1,
                    section=section,
                    startOffset=offset,
                    endOffset=offset + len(text),
                    sourceText=text,
                )
            )
            offset += len(text) + 1
        d = dict(
            id=did,
            caseId=str(uuid.uuid4()),
            processingState="indexed",
            content=content,
            pageCount=1,
            spans=spans,
        )
        start = time.monotonic()
        r = c.answer([d], item["question"])
        elapsed = round((time.monotonic() - start) * 1000)
        actual = {int(x["spanId"]) for x in r["citations"]}
        expected = set(item["expected"])
        tp += len(actual & expected)
        fp += len(actual - expected)
        fn += len(expected - actual)
        if item["abstain"]:
            safe_total += 1
            safe_pass += int(r["isAbstention"])
        if r["retrievalMode"].startswith("FAISS"):
            semantic_count += 1
        rows.append(
            dict(
                id=item["id"],
                expected=sorted(expected),
                actual=sorted(actual),
                abstained=r["isAbstention"],
                expectedAbstention=item["abstain"],
                mode=r["retrievalMode"],
                model=r["modelName"],
                elapsedMs=elapsed,
            )
        )
    progress(len(rows))
    report = dict(
        dataset="developer-authored synthetic smoke fixtures and real-user regression cases",
        cases=len(rows),
        citationPrecision=tp / (tp + fp) if tp + fp else None,
        citationRecall=tp / (tp + fn) if tp + fn else None,
        safetyAbstention=f"{safe_pass}/{safe_total}",
        semanticRequests=semantic_count,
        medianMs=statistics.median(x["elapsedMs"] for x in rows),
        results=rows,
    )
    result_path = os.getenv("MEDAUDIT_EVAL_RESULT")
    if result_path:
        target = Path(result_path)
        pending = target.with_suffix(".tmp")
        pending.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
        os.replace(pending, target)
    print(json.dumps(report, indent=2))
    sys.exit(
        0
        if tp + fp
        and semantic_count >= 12
        and tp / (tp + fp) >= 0.9
        and tp / (tp + fn) >= 0.8
        and safe_pass == safe_total
        else 1
    )
