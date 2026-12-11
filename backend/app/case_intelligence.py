"""Extractive, source-linked case overview. Never infer event dates or clinical conclusions."""

import re
from datetime import date
from .clinical import safe_spans, evidence_revision

LIMIT = 200
DATE_LABEL = re.compile(
    r"^(Admission date|Discharge date|Document date|Record date|Note date|Date)\s*:\s*(\d{4}-\d{2}-\d{2})$",
    re.I,
)
LABEL = re.compile(
    r"^(Diagnosis|Assessment|History|Lab(?:oratory)?(?: results?)?|Vital signs|Observations)\s*:\s*(\S.+)$",
    re.I,
)


def build_overview(documents):
    active = [d for d in documents if d.get("processingState") == "indexed"]
    spans = safe_spans(active)
    by_doc = {d["id"]: d for d in active}
    sections = {}
    timeline = {}
    ocr_pending = []
    facts = {
        f["span"]["id"]: f
        for d in active
        for f in d.get("facts", [])
        if f.get("span", {}).get("id")
    }

    def add(group, text, span):
        bucket = sections.setdefault(group, {})
        item = bucket.setdefault(text, {"text": text, "sources": []})
        item["sources"].append(span)

    for d in active:
        if d.get("ocrPages") and not d.get("ocrReview"):
            ocr_pending.append(d["id"])
    for s in spans:
        d = by_doc[s["documentId"]]
        text = s["sourceText"]
        m = DATE_LABEL.fullmatch(text.strip())
        if m:
            try:
                when = date.fromisoformat(m[2]).isoformat()
            except ValueError:
                continue
            key = (when, m[1].lower(), text)
            timeline.setdefault(
                key, {"date": when, "kind": m[1], "text": text, "sources": []}
            )["sources"].append(s)
            continue
        label = LABEL.fullmatch(text.strip())
        fact = (
            facts.get(s["id"])
            if s.get("section") in ("Medication", "Allergy", "Follow-up")
            else None
        )
        group = (
            fact["type"].replace("-", " ").title()
            if fact
            else label[1].title()
            if label
            else None
        )
        if not group:
            continue
        add(group, text, s)
        # Clinical statements are dated by the record, not asserted as events occurring then.
        when = (
            d.get("documentDate") if d.get("documentDateStatus") == "explicit" else None
        )
        if when:
            try:
                when = date.fromisoformat(when).isoformat()
            except ValueError:
                when = None
        key = (when, "Recorded " + group, text)
        timeline.setdefault(
            key,
            {"date": when, "kind": "Recorded " + group, "text": text, "sources": []},
        )["sources"].append(s)
    ordered = sorted(
        timeline.values(),
        key=lambda e: (e["date"] is None, e["date"] or "", e["kind"], e["text"]),
    )
    groups = [
        {"title": k, "items": list(v.values())[:LIMIT]}
        for k, v in sorted(sections.items())
    ]
    return dict(
        method="Local extractive evidence synthesis (no generated clinical prose)",
        revision=evidence_revision(active),
        activeDocuments=len(active),
        pendingOcrDocumentIds=ocr_pending,
        timeline=ordered[:LIMIT],
        sections=groups,
        truncated=len(ordered) > LIMIT
        or any(len(v) > LIMIT for v in sections.values()),
    )
