"""Sequential, bounded hybrid audit agents. Read-only evidence; no clinical decisions."""

import hashlib, json, time
from collections import Counter
from . import clinical
from .case_intelligence import build_overview

MAX_FINDINGS = 100
REQUIRED = {"admission_note", "medication_list", "discharge_summary"}


def revision(documents, findings):
    # Capture source changes, OCR sign-off, review status and pending processing.
    obj = [
        sorted(
            (
                d["id"],
                d.get("processingState", ""),
                d.get("version", 1),
                d.get("sha256", ""),
                json.dumps(d.get("ocrReview"), sort_keys=True),
            )
            for d in documents
        ),
        clinical.evidence_revision(documents),
        sorted(
            (f["id"], json.dumps(f, sort_keys=True, ensure_ascii=False))
            for f in findings
        ),
    ]
    return hashlib.sha256(json.dumps(obj, ensure_ascii=False).encode()).hexdigest()


def run(case_id, documents, findings, query):
    active = [d for d in documents if d.get("processingState") == "indexed"]
    if not active:
        raise ValueError("No active indexed documents")
    if any(d.get("caseId") != case_id for d in documents):
        raise ValueError("Mixed case evidence")
    stages = []
    started = time.monotonic()

    def stage(key, name, method, status, detail, t):
        stages.append(
            dict(
                id=key,
                name=name,
                method=method,
                status=status,
                detail=detail,
                elapsedMs=round((time.monotonic() - t) * 1000),
            )
        )

    t = time.monotonic()
    spans = clinical.safe_spans(active)
    lookup = {s["id"]: s for s in spans}
    overview = build_overview(active)
    missing = sorted(REQUIRED - {d["type"] for d in active})
    ocr = overview["pendingOcrDocumentIds"]
    pending = [
        d["id"]
        for d in documents
        if d.get("processingState") not in ("indexed", "rejected")
    ]
    stage(
        "extraction",
        "Extraction agent",
        "Existing clinical NLP + extractive synthesis",
        "warning" if missing or ocr or pending or not spans else "completed",
        f"{len(active)} active documents, {len(spans)} exact source spans, {sum(len(d.get('facts', [])) for d in active)} stored extracted facts.",
        t,
    )
    t = time.monotonic()
    retrieval = clinical.answer(active, query, clinical.Budget(60))
    stage(
        "retrieval",
        "Retrieval agent",
        "Local Ollama evidence selection + FAISS or labelled fallback",
        "warning"
        if retrieval["isAbstention"]
        or not retrieval["retrievalMode"].startswith("FAISS")
        else "completed",
        f"{len(retrieval['citations'])} citations; {retrieval['retrievalMode']}.",
        t,
    )
    t = time.monotonic()
    computed = clinical.compare(case_id, active)
    stored = {f["id"]: f for f in findings}
    new_ids = {f["id"] for f in computed}
    stored_ids = set(stored)
    missing_ids = sorted(new_ids - stored_ids)
    extra_ids = sorted(stored_ids - new_ids)
    stage(
        "discrepancy",
        "Discrepancy agent",
        "Deterministic document comparison",
        "warning" if missing_ids or extra_ids else "completed",
        f"{len(computed)} rule candidates; {len(missing_ids)} missing from active registry; {len(extra_ids)} registry-only.",
        t,
    )
    t = time.monotonic()

    def exact(s):
        return (
            isinstance(s, dict)
            and s.get("id") in lookup
            and all(
                s.get(k) == lookup[s["id"]].get(k)
                for k in (
                    "documentId",
                    "documentTitle",
                    "page",
                    "startOffset",
                    "endOffset",
                    "sourceText",
                )
            )
        )

    def valid_pair(f):
        return exact(f.get("admissionEvidence")) and exact(f.get("dischargeEvidence"))

    invalid = sorted({f["id"] for f in computed + findings if not valid_pair(f)})
    invalid_citations = []
    verified = []
    for c in retrieval["citations"]:
        s = lookup.get(c.get("spanId"))
        if not s or any(
            c.get(k) != s.get(v)
            for k, v in [
                ("documentId", "documentId"),
                ("documentTitle", "documentTitle"),
                ("page", "page"),
                ("quote", "sourceText"),
            ]
        ):
            invalid_citations.append(c.get("citationNumber"))
        else:
            verified.append(s)
    if invalid_citations:
        retrieval = dict(
            retrieval,
            answer="Citation validation failed. Inspect the source documents.",
            citations=[],
            isAbstention=True,
            abstentionReason="Invalid source citation",
        )
        verified = []
    # Verify the persisted pair against the newly computed pair, not just individual spans.
    mismatch = sorted(
        f["id"]
        for f in computed
        if f["id"] in stored
        and any(
            f.get(k) != stored[f["id"]].get(k)
            for k in ("category", "admissionEvidence", "dischargeEvidence")
        )
    )
    stage(
        "verification",
        "Verification agent",
        "Exact source offsets, page references and rule registry checks",
        "warning" if invalid or invalid_citations or mismatch or ocr else "completed",
        f"{len(invalid)} invalid finding references; {len(invalid_citations)} invalid retrieval citations; {len(mismatch)} changed registry pairs; {len(ocr)} OCR documents awaiting human comparison.",
        t,
    )
    t = time.monotonic()
    items = []
    counts = Counter()
    for f in computed:
        status = stored.get(f["id"], {}).get("reviewStatus", "unreviewed")
        priority = (
            "attention"
            if f["category"]
            in ("allergy_conflict", "dose_mismatch", "frequency_mismatch")
            else "routine"
        )
        counts[priority] += 1
        items.append(
            dict(
                id=f["id"],
                category=f["category"],
                title=f["title"],
                priority=priority,
                reviewStatus=status,
                evidenceValid=f["id"] not in invalid and f["id"] not in mismatch,
                sources=[
                    s
                    for s in (f.get("admissionEvidence"), f.get("dischargeEvidence"))
                    if exact(s)
                ],
            )
        )
    items.sort(key=lambda f: (f["priority"] != "attention", f["category"], f["id"]))
    stage(
        "prioritization",
        "Prioritization agent",
        "Fixed documentation-review queue ordering",
        "completed",
        f"{counts['attention']} attention-first and {counts['routine']} routine review candidates; not clinical risk scores.",
        t,
    )
    t = time.monotonic()
    unresolved = sum(
        f.get("reviewStatus") not in ("expected_change", "not_applicable")
        for f in findings
    )
    blockers = []
    if missing:
        blockers.append("Missing required document categories: " + ", ".join(missing))
    if pending:
        blockers.append("Documents have outstanding processing states.")
    if ocr:
        blockers.append("OCR sources require human comparison.")
    if unresolved:
        blockers.append(
            f"{unresolved} active registry findings require reviewer decisions."
        )
    if missing_ids or extra_ids or mismatch:
        blockers.append(
            "Rule output differs from stored findings. Investigate before relying on this snapshot."
        )
    if invalid or invalid_citations:
        blockers.append("Evidence verification failed; inspect originals.")
    if not spans:
        blockers.append("No verified extracted source spans.")
    if retrieval["isAbstention"]:
        blockers.append(
            "Retrieval agent abstained; inspect the requested evidence manually."
        )
    elif not retrieval["retrievalMode"].startswith("FAISS"):
        blockers.append("Semantic retrieval unavailable; fallback was used.")
    if len(items) > MAX_FINDINGS:
        blockers.append(
            "Display limited to 100 candidates; use Audit Workspace for all findings."
        )
    stage(
        "reporting",
        "Reporting agent",
        "Structured evidence handoff; no report finalization",
        "warning" if blockers else "completed",
        f"{len(blockers)} review attention items. Human reviewer retains all decisions.",
        t,
    )
    return dict(
        method="Sequential hybrid agents; one local LLM retrieval step, five deterministic stages",
        query=query,
        stages=stages,
        activeDocuments=len(active),
        sourceSpans=len(spans),
        computedFindings=len(computed),
        registryFindings=len(findings),
        unresolved=unresolved,
        priorityCounts=dict(counts),
        items=items[:MAX_FINDINGS],
        truncated=len(items) > MAX_FINDINGS,
        missingRegistryIds=missing_ids[:MAX_FINDINGS],
        extraRegistryIds=extra_ids[:MAX_FINDINGS],
        invalidFindingIds=invalid[:MAX_FINDINGS],
        mismatchedFindingIds=mismatch[:MAX_FINDINGS],
        retrieval=retrieval,
        retrievalSources=verified,
        blockers=blockers,
        elapsedMs=round((time.monotonic() - started) * 1000),
        notice="Synthetic documentation support only. No clinical recommendation, risk score, approval or finalization.",
    )
