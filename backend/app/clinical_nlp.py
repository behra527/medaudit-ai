"""Bounded, deterministic English documentation parsing for synthetic review cases.
No clinical inference: ambiguous quantities, timing and negation are retained, not guessed.
"""

import re, hashlib
from datetime import date
from decimal import Decimal, InvalidOperation

RULE_VERSION = "v4"
EXTRACTION_VERSION = "clinical-rules-v4"
NUM = r"(?:\d+(?:\.\d+)?|\.\d+)"
UNIT = r"(?:micrograms?|milligrams?|grams?|millilit(?:er|re)s?|mcg|[µμ]g|mg|g|m[lL])"
QUANTITY = rf"({NUM})\s*({UNIT})\b"
FREQUENCIES = {
    "once daily": (
        "once daily",
        "once a day",
        "every day",
        "daily",
        "qd",
        "q.d.",
        "od",
        "q24h",
        "every 24 hours",
    ),
    "twice daily": (
        "twice daily",
        "twice a day",
        "bid",
        "b.i.d.",
        "bd",
        "q12h",
        "every 12 hours",
    ),
    "three times daily": (
        "three times daily",
        "three times a day",
        "tid",
        "t.i.d.",
        "tds",
        "q8h",
        "every 8 hours",
    ),
    "four times daily": ("four times daily", "qid", "q.i.d.", "q6h", "every 6 hours"),
    "as needed": ("as needed", "when required", "prn", "p.r.n."),
    "at bedtime": ("at bedtime", "nightly", "qhs"),
    "once weekly": ("once weekly", "weekly", "every week"),
}


def normalize_frequency(value):
    text = re.sub(r"\s+", " ", value.strip().lower()).rstrip(".")
    return next(
        (
            key
            for key, variants in FREQUENCIES.items()
            if text in tuple(v.rstrip(".") for v in variants)
        ),
        text,
    )


def frequency_in(text):
    hits = []
    for canonical, variants in FREQUENCIES.items():
        for v in variants:
            m = re.search(r"(?<!\w)" + re.escape(v.rstrip(".")) + r"(?!\w)", text, re.I)
            if m:
                hits.append((m.start(), m.end(), canonical))
    # A nested 'daily' within 'twice daily' is not a second schedule.
    hits = [
        h
        for h in hits
        if not any(
            k[0] <= h[0] and k[1] >= h[1] and (k[1] - k[0]) > (h[1] - h[0])
            for k in hits
        )
    ]
    values = {h[2] for h in hits}
    # PRN and a scheduled frequency together require context; never equate them.
    return next(iter(values)) if len(values) == 1 else ""


def normalized_quantity(amount, unit):
    u = unit.lower().replace("µ", "u").replace("μ", "u")
    if u in ("mcg", "ug", "microgram", "micrograms"):
        factor = Decimal(".001")
        target = "mg"
    elif u in ("g", "gram", "grams"):
        factor = Decimal(1000)
        target = "mg"
    elif u in ("ml", "milliliter", "milliliters", "millilitre", "millilitres"):
        factor = Decimal(1)
        target = "ml"
    else:
        factor = Decimal(1)
        target = "mg"
    try:
        value = Decimal(amount) * factor
        if value <= 0 or not value.is_finite():
            return ""
        return f"{format(value.normalize(), 'f')} {target}"
    except InvalidOperation:
        return ""


def context_of(text, default="current"):
    if re.search(
        r"\b(?:not taking|not on|discontinued|stopped|held|withheld|ceased|do not take)\b",
        text,
        re.I,
    ):
        return "not_current"
    if re.search(
        r"\b(?:historical|previous|formerly|prior to admission|home medications?|past medications?)\b",
        text,
        re.I,
    ):
        return "historical"
    if re.search(
        r"\b(?:possible|possibly|unclear|unknown|unconfirmed|may be|patient unsure|consider|planned)\b",
        text,
        re.I,
    ):
        return "uncertain"
    return default


# Explicit measurement/diagnosis labels are not medicines. Not a full terminology dictionary.
NON_MED = re.compile(
    r"^(?:age|weight|height|temperature|blood pressure|blood glucose|glucose|hemoglobin|haemoglobin|creatinine|cholesterol|sodium|potassium|calcium|bilirubin|platelets|albumin|urine|fluid intake|output|oxygen|allergy|allergies|follow[- ]?up|date|lab(?:oratory)?(?: result)?|result|total|dose|strength|tablet|capsule)\b",
    re.I,
)


def parse_medication(line, default_context="current"):
    raw = line.strip()
    context = context_of(raw, default_context)
    # Explicit range/negative/weight-based notation cannot establish a single absolute dose.
    ambiguous_quantity = bool(
        re.search(
            rf"{NUM}\s*(?:[-–—]|to)\s*{NUM}\s*{UNIT}\b|(?<!\w)-\s*{NUM}\s*{UNIT}\b",
            raw,
            re.I,
        )
    )
    raw = re.sub(r"^(?:[-*•]\s*|\d+[.)]\s+)", "", raw)
    raw = re.sub(
        r"^(?:historical|previous|home medications?|discontinued|stopped|held|current|active|medications?|medication list|prescribed|taking|takes|continue|start|not taking)\s*(?:[:=–—-]\s*|\s+)",
        "",
        raw,
        flags=re.I,
    )
    raw = re.sub(r"^(?:possible|possibly|unconfirmed)\s*[:=-]?\s*", "", raw, flags=re.I)
    raw = re.sub(
        r"^(?:patient (?:takes|is taking|reports taking))\s+", "", raw, flags=re.I
    )
    # dose-labelled syntax: Drug A, dose: 5 mg ...
    med = re.match(
        rf"^([A-Za-z][A-Za-z0-9 /-]{{0,70}}?)\s*(?:[,=:–—-]\s*)?(?:\bdose\s*[:=]?\s*)?{QUANTITY}\s*(.*)$",
        raw,
        re.I,
    )
    if not med:
        return None
    name, amount, unit, tail = med.groups()
    name = re.sub(r"\s+", " ", name.strip(" ,-:").lower())
    unit = unit.lower()
    if (
        not name
        or NON_MED.search(name)
        or re.search(
            r"\b(?:patient|reports|not|allergic|history|level|concentration|result|increased|decreased|was|is|has|with|taking)\b",
            name,
        )
    ):
        return None
    strength = None
    value = f"{amount} {unit}"
    norm = normalized_quantity(amount, unit)
    status = "unverified"
    explicit = re.search(rf"\bdose\s*[:=]?\s*{QUANTITY}\s*(.*)", tail, re.I)
    if explicit:
        strength = value
        amount, unit, tail = explicit.groups()
        value = f"{amount} {unit.lower()}"
        norm = normalized_quantity(amount, unit)
    elif re.match(
        r"^\s*(?:tablet|capsule|solution|strength|/\s*\d|/\s*ml|per\s*ml)", tail, re.I
    ) or re.search(r"\b(?:strength)\s*$", name, re.I):
        strength = value
        norm = ""
        status = "uncertain"
    # Ambiguous ranges, taper schedules, concentration, negative or unknown quantities.
    if (
        ambiguous_quantity
        or re.search(
            r"^\s*(?:[-–—]\s*\d|to\s+\d|/\s*(?:\d|kg|m2|m²)|per\s+(?:kg|kilogram))",
            tail,
            re.I,
        )
        or re.search(
            r"\b(?:taper|alternating|variable|as directed|dose unknown|dose unclear|increase to|decrease to)\b",
            tail,
            re.I,
        )
        or not norm
    ):
        status = "uncertain"
        norm = ""
    if ambiguous_quantity:
        range_match = re.search(
            rf"({NUM}\s*(?:[-–—]|to)\s*{NUM}\s*{UNIT}\b|(?<!\w)-\s*{NUM}\s*{UNIT}\b)",
            raw,
            re.I,
        )
        if range_match:
            name = re.sub(r"\s+", " ", raw[: range_match.start()].strip(" ,-:").lower())
            value = range_match.group(0)
    if re.match(r"^\s*/\s*(?:kg|m2|m²|ml)", tail, re.I):
        value += re.match(r"^\s*/\s*(?:kg|m2|m²|ml)", tail, re.I).group(0)
    if context == "uncertain":
        status = "uncertain"
    freq = frequency_in(tail)
    if re.search(QUANTITY, tail, re.I):
        status = "uncertain"
        norm = ""
    if (
        not freq
        and re.search(r"\b(?:prn|as needed|when required)\b", tail, re.I)
        and re.search(r"\b(?:daily|weekly|q\d+h|bid|tid)\b", tail, re.I)
    ):
        status = "uncertain"
    if status == "uncertain":
        norm = ""
    route = next(
        (
            route
            for pattern, route in [
                (r"\b(?:oral(?:ly)?|po|by mouth)\b", "oral"),
                (r"\b(?:intravenous|iv)\b", "intravenous"),
                (r"\b(?:subcutaneous|sc|sq)\b", "subcutaneous"),
                (r"\b(?:intramuscular|im)\b", "intramuscular"),
                (r"\btopical\b", "topical"),
            ]
            if re.search(pattern, tail, re.I)
        ),
        None,
    )
    return dict(
        type="medication",
        name=name,
        value=value,
        normalized=norm,
        strength=strength,
        frequency=freq,
        context=context,
        status=status,
        route=route,
        extractionVersion=EXTRACTION_VERSION,
    )


UNKNOWN_ALLERGY = re.compile(
    r"\b(?:unknown|unclear|not documented|not recorded|not assessed|unable to confirm|unconfirmed|possible|pending)\b",
    re.I,
)
NONE_ALLERGY = re.compile(
    r"^(?:no known (?:drug )?allerg(?:y|ies)|no allerg(?:y|ies)|denies (?:any )?(?:drug )?allerg(?:y|ies)|nkda|nka|none(?: reported| known)?)\.?$",
    re.I,
)


def allergy_fact(line, default_context="current"):
    text = line.strip().strip("•-* ")
    context = context_of(text, default_context)
    value = (
        re.sub(
            r"^(?:allergies|allergy(?: status)?(?: to)?|allergic to)\s*[:=–—-]?\s*",
            "",
            text,
            flags=re.I,
        )
        .strip()
        .rstrip(".")
    )
    if UNKNOWN_ALLERGY.search(value) or not value:
        state = "unknown"
        names = []
    elif NONE_ALLERGY.fullmatch(value):
        state = "none"
        names = []
    elif re.match(
        r"^(?:no allergy to|not allergic to|denies allergy to)\s+", value, re.I
    ):
        state = "negative_named"
        names = [
            re.sub(
                r"^(?:no allergy to|not allergic to|denies allergy to)\s+",
                "",
                value,
                flags=re.I,
            )
            .strip()
            .lower()
        ]
    elif re.search(r"\b(?:no |not |denies |except |but |versus |vs\.? )", value, re.I):
        state = "unknown"
        names = []
    else:
        state = "positive"
        names = sorted(
            set(
                re.sub(r"\s+", " ", v.strip().lower())
                for v in re.split(r",|;|\band\b", value, flags=re.I)
                if v.strip()
            )
        )
    if context == "uncertain":
        state = "unknown"
        names = []
    return dict(
        type="allergy",
        name="Allergy",
        value=line,
        normalized=",".join(names)
        if names
        else ("none reported" if state == "none" else ""),
        allergyState=state,
        allergens=names,
        context=context,
        status="uncertain" if state == "unknown" else "unverified",
        extractionVersion=EXTRACTION_VERSION,
    )


def allergy_value(value):
    return allergy_fact(value)["normalized"]


DATE_LINE = re.compile(
    r"^((?:document|record|note|admission|discharge)\s+date|date)\s*:\s*(\d{4}-\d{2}-\d{2})\s*$",
    re.I,
)
SECTION = re.compile(
    r"^(?P<title>(?:current |active |home |past |previous |historical |discontinued |stopped )?medications?|(?:current |complete )?medication list|allergies|allergy status|follow[- ]?up|(?:lab(?:oratory)?(?: results)?|observations|vital signs|diagnosis|history|assessment|plan|clinical notes))\s*:\s*$",
    re.I,
)
ALLERGY_LINE = re.compile(
    r"^(?:allerg(?:y|ies)(?: status)?\b|allergic to\b|not allergic to\b|no (?:known )?(?:drug )?allerg(?:y|ies)\b|denies (?:any )?(?:drug )?allerg(?:y|ies)\b|nkda\b|nka\b)",
    re.I,
)
FOLLOW_LINE = re.compile(r"^(?:follow[- ]?up\b|no follow[- ]?up\b)", re.I)


def follow_fact(line):
    state = (
        "unknown"
        if re.search(
            r"\b(?:not documented|not recorded|unknown|unclear|pending|not specified)\b",
            line,
            re.I,
        )
        else "explicit_none"
        if re.search(
            r"\b(?:not required|not needed|none required|no follow[- ]?up (?:required|needed))\b",
            line,
            re.I,
        )
        else "missing"
        if re.search(r"\b(?:no follow[- ]?up|none|not arranged)\b", line, re.I)
        else "documented"
    )
    if re.fullmatch(r"follow[- ]?up\s*[:=-]?\s*", line, re.I):
        state = "unknown"
    return dict(
        type="follow-up",
        name="Follow-up",
        value=line,
        normalized=line.lower(),
        followupState=state,
        status="uncertain" if state == "unknown" else "unverified",
        extractionVersion=EXTRACTION_VERSION,
    )


def extract_pages(doc, pages):
    spans = []
    facts = []
    offset = 0
    section = "Clinical text"
    default_context = "current"
    dates = set()
    other_dates = set()
    complete = False
    list_uncertain = False
    in_complete_list = False
    for page, text in enumerate(pages, 1):
        for m in re.finditer(r"[^\n]+", text):
            raw = m.group()
            line = raw.strip()
            base = offset + m.start() + len(raw) - len(raw.lstrip())
            if not line:
                continue
            heading = SECTION.fullmatch(line)
            date_match = DATE_LINE.fullmatch(line)
            if date_match:
                try:
                    label = date_match.group(1).lower()
                    parsed = date.fromisoformat(date_match.group(2)).isoformat()
                    if label in ("date", "document date", "record date", "note date"):
                        dates.add(parsed)
                    elif label == {
                        "admission_note": "admission date",
                        "discharge_summary": "discharge date",
                    }.get(doc.payload["type"]):
                        other_dates.add(parsed)
                except ValueError:
                    pass
            if heading:
                title = heading.group("title").lower()
                default_context = context_of(title)
                section = (
                    "Medication"
                    if "medication" in title
                    else "Allergy"
                    if "allerg" in title
                    else "Follow-up"
                    if "follow" in title
                    else "Other"
                )
                in_complete_list = title == "complete medication list"
                if in_complete_list:
                    complete = True
            # Split independent medicine clauses only when every clause is recognizably a medicine.
            # Keep explicit strength/dose constructions, allergy lists and other prose intact.
            pieces = [(0, line)]
            if (
                ";" in line
                and not heading
                and not ALLERGY_LINE.match(line)
                and not re.search(r";\s*dose\b", line, re.I)
            ):
                parts = [
                    (
                        p.start() + len(p.group()) - len(p.group().lstrip()),
                        p.group().strip(),
                    )
                    for p in re.finditer(r"[^;]+", line)
                    if p.group().strip()
                ]
                if len(parts) > 1 and all(
                    parse_medication(p, default_context) for _, p in parts
                ):
                    pieces = parts
            for rel, fragment in pieces:
                fact = None
                kind = section
                if heading:
                    pass
                elif (
                    ALLERGY_LINE.match(fragment)
                    or section == "Allergy"
                    and not date_match
                    and not FOLLOW_LINE.match(fragment)
                    and not parse_medication(fragment, default_context)
                ):
                    kind = "Allergy"
                    fact = allergy_fact(fragment, default_context)
                elif (
                    FOLLOW_LINE.match(fragment)
                    or section == "Follow-up"
                    and not date_match
                    and not parse_medication(fragment, default_context)
                ):
                    kind = "Follow-up"
                    fact = follow_fact(fragment)
                elif not date_match and section != "Other":
                    fact = parse_medication(
                        fragment,
                        default_context if section == "Medication" else "current",
                    )
                    if fact:
                        kind = "Medication"
                    elif in_complete_list:
                        # Explicitly stopped medication without a quantity still establishes that it was mentioned.
                        stop = re.match(
                            r"^(?:stopped|discontinued|held|not taking)\s*[:=-]\s*([A-Za-z][A-Za-z0-9 -]{0,60})$",
                            fragment,
                            re.I,
                        )
                        if stop:
                            fact = dict(
                                type="medication",
                                name=stop.group(1).strip().lower(),
                                value=fragment,
                                normalized="",
                                strength=None,
                                frequency="",
                                context="not_current",
                                status="uncertain",
                                extractionVersion=EXTRACTION_VERSION,
                            )
                        else:
                            list_uncertain = True
                start = base + rel
                sid = hashlib.sha256(f"{doc.id}:{page}:{start}".encode()).hexdigest()[
                    :32
                ]
                span = dict(
                    id=sid,
                    documentId=doc.id,
                    documentType=doc.payload["type"],
                    documentTitle=doc.filename,
                    page=page,
                    section=kind,
                    startOffset=start,
                    endOffset=start + len(fragment),
                    sourceText=fragment,
                )
                spans.append(span)
                if fact:
                    facts.append(dict(fact, span=span))
        offset += len(text) + 1
    dates = dates or other_dates
    document_date = next(iter(dates)) if len(dates) == 1 else None
    return dict(
        doc.payload,
        content="\n".join(pages),
        pageCount=len(pages),
        spans=spans,
        facts=facts,
        processingState="indexed",
        documentDate=document_date,
        documentDateStatus="explicit"
        if document_date
        else "ambiguous"
        if dates
        else "not documented",
        completeMedicationList=complete and not list_uncertain,
        extractionVersion=EXTRACTION_VERSION,
    )


def compare(case_id, docs):
    out = []

    def add(category, a, b, description, da, db):
        # Preserve previous stable IDs when the same evidence pair still supports the same rule.
        key = hashlib.sha256(f"{category}:{a['id']}:{b['id']}".encode()).hexdigest()[
            :36
        ]
        date_a, date_b = da.get("documentDate"), db.get("documentDate")
        timing = (
            f" Recorded document dates: {date_a} and {date_b}."
            if date_a and date_b
            else " One or both document dates are not established."
        )
        if date_a and date_b and date_a > date_b:
            timing += " Dates are reversed relative to document categories; verify chronology."
        if len(out) >= 5000:
            raise ValueError("Finding limit exceeded; reduce case workload")
        out.append(
            dict(
                id=key,
                caseId=case_id,
                ruleId=category + "-" + RULE_VERSION,
                title=category.replace("_", " ").title(),
                category=category,
                severity="info",
                description=description + timing,
                clinicalImpact="Potential documentation difference; verify original evidence, timing and intent. Not a clinical error.",
                admissionEvidence=a,
                dischargeEvidence=b,
                reviewStatus="unreviewed",
                confidenceScore=0,
                evidenceBasis="deterministic rule; not a calibrated probability",
            )
        )

    def meds(facts):
        return [
            f
            for f in facts
            if f["type"] == "medication"
            and f.get("context", "current") == "current"
            and f.get("status") != "uncertain"
        ]

    def allergies(facts):
        result = []
        for f in facts:
            if f["type"] != "allergy" or f.get("context", "current") != "current":
                continue
            if "allergyState" not in f:
                f = dict(
                    f,
                    **{
                        k: v
                        for k, v in allergy_fact(f["value"]).items()
                        if k not in ("span",)
                    },
                )
            if f["allergyState"] != "unknown":
                result.append(f)
        return result

    docs = sorted(
        docs,
        key=lambda d: (
            {"admission_note": 0, "medication_list": 1, "discharge_summary": 2}.get(
                d["type"], 3
            ),
            d.get("id", ""),
            d.get("uploadedAt", ""),
        ),
    )
    for i, a in enumerate(docs):
        for b in docs[i + 1 :]:
            if a["type"] == b["type"]:
                continue
            af = a.get("facts", [])
            bf = b.get("facts", [])
            am, bm = meds(af), meds(bf)
            by_name = {}
            for y in bm:
                by_name.setdefault(y["name"], []).append(y)
            for x in am:
                for y in by_name.get(x["name"], []):
                    if x.get("route") and y.get("route") and x["route"] != y["route"]:
                        continue
                    if (
                        x["normalized"]
                        and y["normalized"]
                        and x["normalized"].split()[-1] == y["normalized"].split()[-1]
                        and x["normalized"] != y["normalized"]
                    ):
                        add(
                            "dose_mismatch",
                            x["span"],
                            y["span"],
                            f"{x['name']}: recorded {x['value']} versus {y['value']}.",
                            a,
                            b,
                        )
                    if (
                        normalize_frequency(x.get("frequency", "")) in FREQUENCIES
                        and normalize_frequency(y.get("frequency", "")) in FREQUENCIES
                        and normalize_frequency(x["frequency"])
                        != normalize_frequency(y["frequency"])
                    ):
                        add(
                            "frequency_mismatch",
                            x["span"],
                            y["span"],
                            "Recorded administration frequencies differ.",
                            a,
                            b,
                        )
            # Aggregate positive lists rather than falsely comparing individual allergens within equivalent lists.
            aa, ba = allergies(af), allergies(bf)
            ap = {
                n for f in aa if f["allergyState"] == "positive" for n in f["allergens"]
            }
            bp = {
                n for f in ba if f["allergyState"] == "positive" for n in f["allergens"]
            }
            an = {
                n
                for f in aa
                if f["allergyState"] == "negative_named"
                for n in f["allergens"]
            }
            bn = {
                n
                for f in ba
                if f["allergyState"] == "negative_named"
                for n in f["allergens"]
            }
            none_a = next((f for f in aa if f["allergyState"] == "none"), None)
            none_b = next((f for f in ba if f["allergyState"] == "none"), None)
            # Explicit negative and positive statements about the same allergen, or differing documented positive lists.
            if ap and none_b:
                x = next(f for f in aa if f["allergyState"] == "positive")
                add(
                    "allergy_conflict",
                    x["span"],
                    none_b["span"],
                    "Positive allergy statement differs from a general negative statement.",
                    a,
                    b,
                )
            elif bp and none_a:
                y = next(f for f in ba if f["allergyState"] == "positive")
                add(
                    "allergy_conflict",
                    none_a["span"],
                    y["span"],
                    "General negative allergy statement differs from a positive statement.",
                    a,
                    b,
                )
            elif ap and bp and ap != bp:
                x = next(
                    (
                        f
                        for f in aa
                        if f["allergyState"] == "positive" and set(f["allergens"]) - bp
                    ),
                    next(f for f in aa if f["allergyState"] == "positive"),
                )
                y = next(
                    (
                        f
                        for f in ba
                        if f["allergyState"] == "positive" and set(f["allergens"]) - ap
                    ),
                    next(f for f in ba if f["allergyState"] == "positive"),
                )
                add(
                    "allergy_conflict",
                    x["span"],
                    y["span"],
                    "Documented positive allergy lists differ; this is not proof of a contradictory clinical state.",
                    a,
                    b,
                )
            elif ap & bn or bp & an:
                x = next(f for f in aa if set(f["allergens"]) & ((ap & bn) | (bp & an)))
                y = next(f for f in ba if set(f["allergens"]) & ((ap & bn) | (bp & an)))
                add(
                    "allergy_conflict",
                    x["span"],
                    y["span"],
                    "Named positive and negative allergy statements differ.",
                    a,
                    b,
                )
            if (
                b["type"] == "discharge_summary"
                and a["type"] == "admission_note"
                and a.get("spans")
                and b.get("spans")
            ):
                follow = [f for f in bf if f["type"] == "follow-up"]
                positive = any(
                    f.get("followupState", "documented")
                    in ("documented", "explicit_none")
                    for f in follow
                )
                if not positive:
                    source = next(
                        (f["span"] for f in af if f["type"] == "follow-up"),
                        a["spans"][0],
                    )
                    anchor = follow[0]["span"] if follow else b["spans"][0]
                    add(
                        "missing_followup",
                        source,
                        anchor,
                        "No clear follow-up plan detected in discharge text. A document anchor is not proof of absence.",
                        a,
                        b,
                    )
            # Missing medication is a documentation flag only when the target explicitly claims to be complete.
            if (
                b["type"] == "discharge_summary"
                and b.get("completeMedicationList")
                and b.get("spans")
            ):
                all_names = {f["name"] for f in bf if f["type"] == "medication"}
                anchor = next(
                    (
                        s
                        for s in b["spans"]
                        if s["sourceText"].strip().lower()
                        == "complete medication list:"
                    ),
                    None,
                )
                if anchor:
                    for x in am:
                        if x["name"] not in all_names:
                            add(
                                "omitted_medication",
                                x["span"],
                                anchor,
                                f"{x['name']} appears in the earlier record but was not detected in the explicitly complete discharge medication list. Verify whether omission is intentional.",
                                a,
                                b,
                            )
    return list({f["id"]: f for f in out}.values())
