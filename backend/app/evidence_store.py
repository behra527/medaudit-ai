"""Normalized evidence mirror; original document and source offsets remain authoritative."""

import hashlib
from sqlalchemy import delete, select
from .db import SourceSpan, ClinicalFact, ModelRegistry, Document, now


def sync_document(s, doc):
    s.execute(delete(ClinicalFact).where(ClinicalFact.document_id == doc.id))
    s.execute(delete(SourceSpan).where(SourceSpan.document_id == doc.id))
    for span in doc.payload.get("spans", []):
        s.add(
            SourceSpan(
                id=span["id"], document_id=doc.id, page=span["page"], payload=span
            )
        )
    s.flush()
    for i, fact in enumerate(doc.payload.get("facts", [])):
        key = hashlib.sha256(f"{doc.id}:{fact['span']['id']}:{i}".encode()).hexdigest()
        s.add(
            ClinicalFact(
                id=key,
                document_id=doc.id,
                source_span_id=fact["span"]["id"],
                payload=fact,
            )
        )
    s.flush()


def backfill(s):
    for d in s.scalars(select(Document)):
        sync_document(s, d)


def register_configured(s, model, embed):
    for kind, tag in [("llm", model), ("embedding", embed)]:
        prev = s.get(ModelRegistry, kind)
        if not prev or prev.payload.get("tag") != tag:
            s.merge(
                ModelRegistry(
                    id=kind,
                    payload={
                        "kind": kind,
                        "tag": tag,
                        "runtime": "Ollama (local)",
                        "configuredAt": now(),
                    },
                )
            )
