"""Bounded source-linked graph and declarative documentation checks; no clinical inference."""

import hashlib, json, re
from collections import defaultdict
from typing import Literal
from pydantic import BaseModel, Field, model_validator, ConfigDict
from .clinical import safe_spans, evidence_revision
from .case_intelligence import build_overview

Category = Literal["admission_note", "medication_list", "discharge_summary"]
Section = Literal[
    "Medication", "Allergy", "Follow-up", "Diagnosis", "Laboratory", "Vital signs"
]
MAX_RULES = 30
MAX_GRAPH = 200


class Rule(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,49}$")
    title: str = Field(min_length=1, max_length=100)
    category: Category
    kind: Literal["required_document", "required_section", "required_phrase"]
    section: Section | None = None
    phrase: str | None = Field(default=None, min_length=1, max_length=150)
    enabled: bool = True
    priority: Literal["attention", "routine"] = "routine"

    @model_validator(mode="after")
    def validate_config(self):
        if (self.kind == "required_section") != (self.section is not None) or (
            self.kind == "required_phrase"
        ) != (self.phrase is not None):
            raise ValueError("Choose only the parameter matching the rule kind")
        return self


class RuleSet(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    rules: list[Rule] = Field(max_length=MAX_RULES)

    @model_validator(mode="after")
    def unique(self):
        if len({r.id for r in self.rules}) != len(self.rules):
            raise ValueError("Rule IDs must be unique")
        return self


def default_rules():
    return [
        Rule(
            id="admission-diagnosis",
            title="Admission diagnosis statement",
            category="admission_note",
            kind="required_section",
            section="Diagnosis",
        ),
        Rule(
            id="discharge-allergy",
            title="Discharge allergy statement",
            category="discharge_summary",
            kind="required_section",
            section="Allergy",
            priority="attention",
        ),
        Rule(
            id="discharge-followup",
            title="Discharge follow-up statement",
            category="discharge_summary",
            kind="required_section",
            section="Follow-up",
            priority="attention",
        ),
        Rule(
            id="medication-document",
            title="Medication list document present",
            category="medication_list",
            kind="required_document",
        ),
    ]


def _active(docs):
    if len({d.get("caseId") for d in docs}) > 1:
        raise ValueError("Mixed case evidence rejected")
    return [d for d in docs if d.get("processingState") == "indexed"]


def graph(documents):
    active = _active(documents)
    overview = build_overview(active)
    nodes = []
    edges = []
    docids = set()
    for d in sorted(active, key=lambda d: d["id"]):
        docids.add(d["id"])
        nodes.append(
            dict(
                id="doc:" + d["id"],
                kind="document",
                label=d.get("filename") or d.get("title") or d["id"],
                documentId=d["id"],
                version=d.get("version", 1),
                ocrPending=bool(d.get("ocrPages") and not d.get("ocrReview")),
            )
        )
    # Exact recorded statements, not merged inferred diagnoses or therapeutic relationships.
    count = 0
    truncated = overview["truncated"]
    for group in overview["sections"]:
        for item in group["items"]:
            if count >= MAX_GRAPH:
                truncated = True
                break
            key = (
                "statement:"
                + hashlib.sha256(
                    json.dumps(
                        [group["title"], item["text"]], ensure_ascii=False
                    ).encode()
                ).hexdigest()[:24]
            )
            nodes.append(
                dict(
                    id=key,
                    kind="statement",
                    label=item["text"],
                    category=group["title"],
                    sources=item["sources"],
                )
            )
            for did in sorted({s["documentId"] for s in item["sources"]} & docids):
                edges.append(
                    dict(
                        source="doc:" + did, target=key, relation="documents_statement"
                    )
                )
            count += 1
    return dict(
        nodes=nodes,
        edges=edges,
        activeDocuments=len(active),
        statementCount=count,
        truncated=truncated,
        revision=evidence_revision(active),
        notice="Documented statements only; links indicate source provenance, not clinical causality. Conflicts are retained.",
    )


def _matches(rule, s):
    if rule.kind == "required_phrase":
        return rule.phrase.casefold() in s["sourceText"].casefold()
    if rule.section in ("Medication", "Allergy", "Follow-up"):
        return s.get("section") == rule.section
    patterns = {
        "Diagnosis": r"^\s*diagnosis\s*:",
        "Laboratory": r"^\s*lab(?:oratory)?(?: results?)?\s*:",
        "Vital signs": r"^\s*vital signs\s*:",
    }
    return bool(re.match(patterns[rule.section], s["sourceText"], re.I))


def evaluate(documents, config):
    active = _active(documents)
    spans = defaultdict(list)
    for s in safe_spans(active):
        spans[s["documentId"]].append(s)
    rows = []
    for rule in config.rules:
        if not rule.enabled:
            continue
        targets = [d for d in active if d.get("type") == rule.category]
        if not targets:
            rows.append(
                dict(
                    ruleId=rule.id,
                    title=rule.title,
                    priority=rule.priority,
                    status="attention"
                    if rule.kind == "required_document"
                    else "not_applicable",
                    documentId=None,
                    documentTitle=None,
                    sources=[],
                    detail="No active indexed document of this category; absence from this check does not establish clinical absence.",
                )
            )
            continue
        for d in targets:
            matched = (
                []
                if rule.kind == "required_document"
                else [s for s in spans[d["id"]] if _matches(rule, s)]
            )
            pending = bool(d.get("ocrPages") and not d.get("ocrReview"))
            ok = rule.kind == "required_document" or bool(matched)
            status = "attention" if pending or not ok else "matched"
            detail = (
                "OCR source comparison pending."
                if pending
                else "Required document exists."
                if rule.kind == "required_document"
                else "Recorded text matched; meaning and accuracy not assessed."
                if ok
                else "Required text was not detected; inspect original document."
            )
            rows.append(
                dict(
                    ruleId=rule.id,
                    title=rule.title,
                    priority=rule.priority,
                    status=status,
                    documentId=d["id"],
                    documentTitle=d.get("filename")
                    or d.get("title")
                    or (
                        spans[d["id"]][0]["documentTitle"]
                        if spans[d["id"]]
                        else d["id"]
                    ),
                    sources=matched[:10],
                    detail=detail,
                )
            )
    rows.sort(
        key=lambda x: (
            x["status"] != "attention",
            x["priority"] != "attention",
            x["title"],
            x["documentId"] or "",
        )
    )
    return dict(
        ruleRevision=config.revision,
        evidenceRevision=evidence_revision(active),
        results=rows,
        counts={
            k: sum(x["status"] == k for x in rows)
            for k in ("matched", "attention", "not_applicable")
        },
        notice="Supplemental documentation checks only. Text presence does not prove correctness. Existing discrepancy rules and finalization gates are unchanged.",
    )
