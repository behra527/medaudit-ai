"""Local, versioned PDF snapshot. Clinical text is quoted, never generated."""

import io
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.enums import TA_RIGHT

PURPLE = colors.HexColor("#4B49AC")
INK = colors.HexColor("#202238")
MUTED = colors.HexColor("#555B70")


def render(
    case, documents, findings, events, summary, reviewer, model, stamp, version=None
):
    buf = io.BytesIO()
    status = f"FINALIZED | VERSION {version}" if version else "DRAFT | NOT FINALIZED"
    styles = {
        k: ParagraphStyle(
            k,
            fontName="Helvetica-Bold"
            if k in ("title", "heading", "label")
            else "Helvetica",
            fontSize=size,
            leading=leading,
            textColor=color,
            spaceAfter=after,
            splitLongWords=True,
        )
        for k, size, leading, color, after in [
            ("title", 23, 28, PURPLE, 10),
            ("heading", 14, 18, PURPLE, 8),
            ("label", 10, 14, INK, 3),
            ("body", 9.5, 14, INK, 5),
            ("small", 8, 11, MUTED, 4),
        ]
    }

    def p(text, style="body"):
        return Paragraph(
            escape(str(text if text is not None else "Not documented")).replace(
                "\n", "<br/>"
            ),
            styles[style],
        )

    parts = [
        p("Clinical documentation audit", "title"),
        p(f"{case.code} | {status}", "label"),
        p(
            f"{case.label} | Generated {stamp} (UTC) | Reviewer: {reviewer} | Configured model: {model}",
            "small",
        ),
        p(
            "Synthetic records only. Unsigned documentation review; not a clinical determination.",
            "small",
        ),
    ]

    def section(title):
        parts.extend([Spacer(1, 8), p(title, "heading")])

    def table(rows, widths):
        data = [
            [p(v, "label" if i == 0 else "body") for v in row]
            for i, row in enumerate(rows)
        ]
        t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E9E8FA")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    (
                        "ROWBACKGROUNDS",
                        (0, 1),
                        (-1, -1),
                        [colors.white, colors.HexColor("#F5F7FF")],
                    ),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.6, PURPLE),
                ]
            )
        )
        parts.append(t)

    active = [f for f in findings if not f.get("retired")]
    retired = [f for f in findings if f.get("retired")]
    unresolved = sum(
        f["reviewStatus"] not in ("expected_change", "not_applicable") for f in active
    )
    section("01  Audit summary")
    table(
        [
            ["Metric", "Recorded result"],
            [
                "Active indexed documents",
                sum(d["processingState"] == "indexed" for d in documents),
            ],
            [
                "Withdrawn / excluded documents",
                sum(d["processingState"] == "rejected" for d in documents),
            ],
            ["Active findings", len(active)],
            ["Active unresolved findings", unresolved],
            ["Retired historical findings", len(retired)],
            ["Recorded review decisions", len(events)],
        ],
        [220, 285],
    )
    section("02  Recorded case information")
    for name, key in [
        ("Age", "age"),
        ("Gender", "gender"),
        ("Diagnosis", "primaryDiagnosis"),
        ("Admission", "admissionDate"),
        ("Discharge", "dischargeDate"),
    ]:
        parts.append(p(f"{name}: {summary.get(key) or 'Not documented'}"))
    section("03  Source document inventory and integrity")
    for d in documents:
        parts.extend(
            [
                p(
                    f"{d['title']} | {d['type'].replace('_', ' ')} | v{d.get('version', 1)} | {('superseded' if d.get('supersededByDocumentId') else d['processingState'])}",
                    "label",
                ),
                p("SHA-256: " + d["sha256"], "small"),
            ]
        )
        if d.get("supersededByDocumentId"):
            parts.append(
                p("Superseded by document: " + d["supersededByDocumentId"], "small")
            )
        if d.get("ocrPages"):
            parts.append(
                p(
                    "OCR pages: "
                    + ", ".join(str(x["page"]) for x in d["ocrPages"])
                    + " | OCR engine confidence is not clinical accuracy.",
                    "small",
                )
            )
            review = d.get("ocrReview")
            parts.append(
                p(
                    (
                        "OCR source comparison: "
                        + review["reviewer"]
                        + " | "
                        + review["reviewedAt"]
                        + " | "
                        + review["notes"]
                    )
                    if review
                    else "OCR source comparison: pending",
                    "small",
                )
            )
        if d.get("replacesDocumentId"):
            parts.append(p("Replaces document: " + d["replacesDocumentId"], "small"))
        if d.get("rejectionReason"):
            parts.append(p("Withdrawal reason: " + d["rejectionReason"]))
    section("04  Extracted clinical evidence (active sources)")
    for d in documents:
        if d["processingState"] != "indexed":
            continue
        parts.append(p(d["title"], "label"))
        for f in d.get("facts", []):
            name = str(f["name"])
            value = str(f.get("value") or "")
            fact = (
                value
                if value.lower().startswith(name.lower() + ":")
                else f"{name}: {value}"
            )
            parts.append(
                p(
                    " | ".join(
                        [fact]
                        + ([str(f["frequency"])] if f.get("frequency") else [])
                        + [f"page {f['span']['page']}", f.get("status", "unverified")]
                    ),
                    "small",
                )
            )
    for heading, items in [
        ("05  Active discrepancy findings", active),
        ("06  Retired findings and original evidence", retired),
    ]:
        section(heading)
        if not items:
            parts.append(p("No findings in this category."))
        for i, f in enumerate(items, 1):
            parts.extend(
                [
                    p(
                        f"{i}. {f['title']} | {f['reviewStatus'].replace('_', ' ')}",
                        "label",
                    ),
                    p(f["description"]),
                    p("Rule: " + f["ruleId"], "small"),
                ]
            )
            for e in (f["admissionEvidence"], f["dischargeEvidence"]):
                parts.append(
                    p(f"{e['documentTitle']} | page {e['page']}: {e['sourceText']}")
                )
            parts.append(
                p(
                    f"Reviewer: {f.get('reviewedBy') or 'Not reviewed'} | {f.get('reviewedAt') or '-'} | Notes: {f.get('reviewerNotes') or '-'}"
                )
            )
            if f.get("retired"):
                parts.append(
                    p(
                        "Retired: "
                        + str(f.get("retiredAt", ""))
                        + " | "
                        + str(f.get("retiredReason", "")),
                        "small",
                    )
                )
            parts.append(Spacer(1, 5))
    section("07  Human review history")
    for e in events:
        parts.extend(
            [
                p(
                    f"{e.actor} | {e.created} | {e.payload.get('newStatus', '').replace('_', ' ')}",
                    "label",
                ),
                p(e.payload.get("comment", "")),
                p("Finding: " + str(e.payload.get("findingId", "")), "small"),
            ]
        )
    if not events:
        parts.append(p("No decisions recorded."))
    section("08  Audit conclusion")
    parts.append(
        p(
            f"{unresolved} active unresolved finding(s). {len(retired)} historical finding(s) retained. "
            + (
                "This snapshot was finalized by the named reviewer."
                if version
                else "This report is a draft and must not be treated as finalized."
            )
            + " No absence of findings establishes clinical safety."
        )
    )

    def page(canvas, doc):
        w, h = A4
        canvas.setFillColor(PURPLE)
        canvas.rect(0, h - 36, w, 36, fill=1, stroke=0)
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 11)
        canvas.drawString(45, h - 22, "MedAudit AI  |  LOCAL WORKSPACE")
        canvas.setFillColor(MUTED)
        canvas.setFont("Helvetica", 8)
        canvas.drawString(45, 25, "SYNTHETIC ONLY  |  " + status)
        canvas.drawRightString(w - 45, 25, f"Page {doc.page}")
        canvas.setStrokeColor(colors.HexColor("#E4E7EF"))
        canvas.line(45, 36, w - 45, 36)

    SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=45,
        rightMargin=45,
        topMargin=54,
        bottomMargin=48,
        title=f"MedAudit AI {case.code}",
        author="MedAudit AI",
    ).build(parts, onFirstPage=page, onLaterPages=page)
    return buf.getvalue()
