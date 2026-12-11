"""Read explicitly labelled metadata from authorized indexed sources. Never infer demographics."""

import re
from datetime import date


def summarize(documents):
    vals = {
        k: set()
        for k in ("age", "gender", "primaryDiagnosis", "admissionDate", "dischargeDate")
    }
    for d in documents:
        if d.get("processingState") != "indexed":
            continue
        spans = d.get("spans", [])
        for i, s in enumerate(spans):
            text = s["sourceText"].strip()
            m = re.fullmatch(
                r"(Age|Gender|Sex|Diagnosis|Admission date|Discharge date)\s*:\s*(.*)",
                text,
                re.I,
            )
            if not m:
                continue
            key = {
                "age": "age",
                "gender": "gender",
                "sex": "gender",
                "diagnosis": "primaryDiagnosis",
                "admission date": "admissionDate",
                "discharge date": "dischargeDate",
            }[m[1].lower()]
            v = m[2].strip()
            if (
                key == "primaryDiagnosis"
                and not v
                and i + 1 < len(spans)
                and spans[i + 1]["page"] == s["page"]
            ):
                nxt = spans[i + 1]["sourceText"].strip()
                v = (
                    nxt
                    if not ":" in nxt and spans[i + 1].get("section") == "Other"
                    else ""
                )
            if not v:
                continue
            if key == "age":
                if not re.fullmatch(r"\d{1,3}(?: years?)?", v, re.I):
                    continue
                v = int(v.split()[0])
                if not 0 <= v <= 130:
                    continue
            elif key.endswith("Date"):
                try:
                    v = date.fromisoformat(v).isoformat()
                except ValueError:
                    continue
            elif len(v) > 200:
                continue
            vals[key].add(v)
    return {
        k: (
            next(iter(v))
            if len(v) == 1
            else ("Conflicting records" if len(v) > 1 else "Not specified")
            if k != "age"
            else 0
        )
        for k, v in vals.items()
    }
