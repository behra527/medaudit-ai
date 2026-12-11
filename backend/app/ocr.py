"""Optional, bounded offline English OCR. No remote services, no shell invocation."""

import csv, io, os, shutil, subprocess, tempfile, time
from pathlib import Path

MAX_OCR_PAGES = 20
MAX_PIXELS = 12_000_000
LOW_CONFIDENCE = 80


def executable():
    configured = os.getenv("MEDAUDIT_TESSERACT_PATH", "").strip()
    if configured:
        return str(Path(configured)) if Path(configured).is_file() else None
    return shutil.which("tesseract") or next(
        (
            str(p)
            for p in [
                Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
                Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
            ]
            if p.is_file()
        ),
        None,
    )


def parse_tsv(raw):
    groups = {}
    scores = []
    for row in csv.DictReader(io.StringIO(raw), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row.get("level") != "5" or not (row.get("text") or "").strip():
            continue
        try:
            score = float(row["conf"])
        except (ValueError, KeyError):
            continue
        if not 0 <= score <= 100:
            continue
        key = tuple(row[k] for k in ("block_num", "par_num", "line_num"))
        groups.setdefault(key, []).append((row["text"].strip(), score))
        scores.append(score)
    lines = [" ".join(w for w, _ in words) for words in groups.values()]
    low = [
        {
            "text": " ".join(w for w, _ in words),
            "minimumWordConfidence": round(min(s for _, s in words), 1),
        }
        for words in groups.values()
        if min(s for _, s in words) < LOW_CONFIDENCE
    ]
    return "\n".join(lines), dict(
        meanWordConfidence=round(sum(scores) / len(scores), 1) if scores else None,
        wordCount=len(scores),
        lowConfidenceLines=low[:200],
        lowConfidenceLineCount=len(low),
    )


def read_page(page, deadline):
    exe = executable()
    if not exe:
        raise ValueError(
            "OCR unavailable: install local Tesseract with English language data."
        )
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise ValueError("OCR document time budget exceeded.")
    if page.rect.width <= 0 or page.rect.height <= 0:
        raise ValueError("Invalid scan dimensions.")
    scale = min(200 / 72, (MAX_PIXELS / (page.rect.width * page.rect.height)) ** 0.5)
    if scale < 0.5:
        raise ValueError("Scan dimensions exceed OCR limits.")
    import pymupdf

    pix = page.get_pixmap(
        matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csGRAY, alpha=False
    )
    if pix.width * pix.height > MAX_PIXELS + 10000:
        raise ValueError("Scan pixel limit exceeded.")
    with tempfile.TemporaryDirectory(prefix="medaudit-ocr-") as folder:
        image = Path(folder) / "page.png"
        pix.save(str(image))
        try:
            output = subprocess.run(
                [exe, str(image), "stdout", "-l", "eng", "--psm", "6", "tsv"],
                capture_output=True,
                timeout=min(35, remaining),
                check=False,
            )
        except subprocess.TimeoutExpired:
            raise ValueError("OCR page time budget exceeded.")
        except OSError:
            raise ValueError("OCR unavailable: local executable could not start.")
        if output.returncode or len(output.stdout) > 8_000_000:
            raise ValueError(
                "OCR failed: verify English language data and scan quality."
            )
        text, metrics = parse_tsv(output.stdout.decode("utf-8", errors="strict"))
    if not text.strip():
        raise ValueError("OCR produced no readable text on a scanned page.")
    return text, metrics
