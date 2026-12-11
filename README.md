# MedAudit AI

**Local-First Clinical Document Quality Assurance, Discrepancy Detection & Evidence Traceability Platform**

[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![FAISS](https://img.shields.io/badge/Vector_Search-FAISS-0467DF)](https://github.com/facebookresearch/faiss)
[![Ollama](https://img.shields.io/badge/Local_LLM-Ollama_(qwen3.5%3A2b)-111827)](https://ollama.com/)
[![OCR](https://img.shields.io/badge/Offline_OCR-Tesseract-2E7D32)](https://github.com/tesseract-ocr/tesseract)

> **Important Notice:** Designed strictly for synthetic clinical records, academic research, and demonstration workflows. MedAudit AI does not provide medical advice or diagnoses and is not a certified medical device.

---

## Overview

**MedAudit AI** is a privacy-preserving, local-first clinical document auditing platform that cross-checks **Admission Notes**, **Medication Lists**, and **Discharge Summaries** within isolated patient cases. Every extracted clinical fact, cross-document discrepancy, knowledge graph statement, and RAG answer is anchored to exact document IDs, page numbers, and character offsets (`startOffset`–`endOffset`), while keeping human clinical reviewers in full control of every final decision.

### Key Capabilities

- **Role-Based Access Control (RBAC):** Dedicated portals for **Clinical Reviewers** (case workspace, uploads, OCR verification, discrepancy review, grounded Q&A, audit reports) and **Administrators** (user onboarding & recovery codes, model registry, RAG/rule evaluation, runtime settings, operational analytics, encrypted/zipped backups).
- **Multi-Format Document Intake & Offline OCR:** Supports `.pdf` (native & scanned), `.txt` (UTF-8), `.png`, and `.jpg`/`.jpeg` uploads with SHA-256 deduplication, version replacement (auto-retiring superseded findings), background job queuing, and offline **Tesseract OCR** with word-confidence telemetry and mandatory human OCR sign-off.
- **Deterministic Clinical NLP & Discrepancy Engine (`v4`):** Extracts medications (with unit normalization such as `mcg`/`mg`/`g` and frequency canonicalization such as `qd` → `once daily`), allergies, follow-up instructions, diagnoses, labs, and vitals, detecting 5 discrepancy categories:
  - `dose_mismatch`
  - `frequency_mismatch`
  - `allergy_conflict`
  - `omitted_medication`
  - `missing_followup`
- **Grounded Local RAG & Safety Guardrails:** Case-scoped semantic retrieval powered by **FAISS** (`IndexFlatIP`) + local Ollama embeddings (`nomic-embed-text`) and extractive answer synthesis (`qwen3.5:2b`), with built-in abstention guardrails that block prescribing, dosing advice, and prompt-injection overrides.
- **6-Stage Sequential Multi-Agent Audit:** Orchestrates Extraction, Retrieval, Discrepancy, Verification, Prioritization, and Reporting handoff stages with strict citation & offset integrity validation.
- **Medical Knowledge Graph & Documentation Rule Checks:** Renders source-linked provenance graphs and evaluates declarative documentation completeness rules without clinical inference.
- **Immutable Audit Trail & Versioned PDF Reports:** Logs every review decision and generates versioned, checksummed PDF audit reports via **ReportLab**.

---

## Architecture & Workflows

### System Architecture

```mermaid
flowchart LR
    UI["React 19 + TypeScript + Vite<br/>(Reviewer & Admin Portals)"] -->|HTTPS / REST API| API["FastAPI Backend<br/>(RBAC, Validation, Audit Log)"]
    API --> DB[("PostgreSQL / SQLite<br/>Cases, Docs, Findings, Jobs, Events")]
    API --> Worker["Background Worker<br/>(PyMuPDF + Tesseract OCR + Clinical NLP v4)"]
    Worker --> DB
    Worker --> FAISS[("Per-Case FAISS Index<br/>Vector Cache")]
    API -->|Local Loopback HTTP| Ollama["Local Ollama Runtime<br/>qwen3.5:2b + nomic-embed-text"]
    API --> PDF["ReportLab PDF Engine<br/>Versioned Audit Reports"]
```

### Clinical Review & Finalization Pipeline

```mermaid
flowchart TD
    A["Upload 3 Case Documents<br/>(Admission Note · Medication List · Discharge Summary)"] --> B{"Scanned Image /<br/>Image-Only PDF?"}
    B -- Yes --> C["Offline Tesseract OCR<br/>Confidence & Line Metrics"]
    B -- No --> D["Native Text Extraction<br/>(PyMuPDF / UTF-8)"]
    C --> E["Clinical NLP v4 & Discrepancy Engine<br/>Exact Span Offsets + 5 Rule Categories"]
    D --> E
    E --> F["Human Reviewer Workspace<br/>Inspect Source Evidence Pairs & Grounded Q&A"]
    C --> G["Human OCR Comparison Gate<br/>Verify Scanned Source"]
    F --> H{"Resolution Path"}
    H -->|Record Decision| I["Expected Change / Not Applicable<br/>(Resolved = Total)"]
    H -->|Upload Corrected Doc| J["Supersede Old Version<br/>Auto-Retire Prior Findings"]
    G --> K["All Gates Cleared"]
    I --> K
    J --> K
    K --> L["Finalize Case & Export<br/>Versioned PDF Audit Report"]
```

### Six-Stage Hybrid Multi-Agent Audit

```mermaid
flowchart LR
    S1["1. Extraction Agent<br/>Spans, Facts & Pending OCR"] --> S2["2. Retrieval Agent<br/>FAISS + Local Ollama Q&A"]
    S2 --> S3["3. Discrepancy Agent<br/>Deterministic Pair Comparison"]
    S3 --> S4["4. Verification Agent<br/>Offsets, Pages & Citation Integrity"]
    S4 --> S5["5. Prioritization Agent<br/>Attention-First Queue Ordering"]
    S5 --> S6["6. Reporting Agent<br/>Blockers & Human Handoff"]
```

---

## Screenshots

### Clinical Reviewer Dashboard
![Clinical Reviewer Dashboard](docs/screenshots/01-clinical-dashboard.png)

### Discrepancy Findings (Side-by-Side Source Evidence)
![Discrepancy Findings](docs/screenshots/02-discrepancy-findings.png)

### Medical AI Assistant (Grounded Local RAG & Citations)
![Medical AI Assistant](docs/screenshots/03-medical-ai-assistant.png)

### Multi-Agent Audit (6-Stage Hybrid Pipeline)
![Multi-Agent Audit](docs/screenshots/04-multi-agent-audit.png)

### Medical Knowledge Graph (Source Provenance)
![Medical Knowledge Graph](docs/screenshots/05-knowledge-graph.png)

### Administrator Operations Dashboard
![Administrator Dashboard](docs/screenshots/06-admin-dashboard.png)

---

## Project Structure

```text
MedAudit_AI/
├── backend/                  # FastAPI API, background worker, NLP/OCR/RAG engine, Alembic, tests
│   ├── app/                  # Core modules (main, clinical, clinical_nlp, ocr, knowledge_rules, agent_audit, reporting, db, security)
│   ├── alembic/              # Database schema migrations
│   ├── evaluation/           # Deterministic rule & RAG evaluation fixtures
│   ├── scripts/              # Local RAG evaluation runner
│   └── tests/                # Pytest API, extraction, security, and RAG test suite
├── frontend/                 # React 19 + TypeScript + Tailwind CSS v4 + Vite application
│   ├── public/               # Static release metadata
│   ├── scripts/              # End-to-end Playwright browser acceptance suite
│   ├── src/                  # Components, views, context, API client, TypeScript types
│   └── tests/                # Node unit test suite
├── examples/                 # Synthetic clinical test cases (including OCR & complete-system-check samples)
├── docs/screenshots/         # UI screenshots embedded in documentation
├── compose.yaml              # Local PostgreSQL service definition
├── setup.ps1                 # One-time setup (env, PostgreSQL, Python venv, migrations, frontend build)
└── start.ps1                 # Start FastAPI server & serve built frontend
```

---

## Prerequisites

- **Python 3.12** (`py -3.12 --version`)
- **Node.js & npm**
- **Docker Desktop** (for local PostgreSQL via `compose.yaml`)
- **Tesseract OCR** (optional, required for scanned PDF/PNG/JPEG OCR extraction)
- **Ollama** (optional, required for FAISS semantic search & local Q&A; default models: `qwen3.5:2b` and `nomic-embed-text`)

---

## Quick Start (Windows PowerShell)

### 1. First-Time Setup

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1 -Model 'qwen3.5:2b' -EmbeddingModel 'nomic-embed-text'
```

This creates `backend/.env` (including a generated `MEDAUDIT_SETUP_CODE`), starts PostgreSQL, installs Python and Node dependencies, applies Alembic migrations, and builds `frontend/dist`.

### 2. Start the Application

```powershell
.\start.ps1
```

By default the app runs at `http://127.0.0.1:8000` (pass `-Port 8001` if port `8000` is already in use). Open `/docs` for the interactive API reference.

### 3. Development Mode (Two Terminals)

**Backend:**
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Frontend (Hot Reload):**
```powershell
cd frontend
npm run dev
```

Frontend dev server runs at `http://127.0.0.1:5173` and proxies `/api` requests to FastAPI.

---

## Testing, Evaluation & Backup

### Backend Tests
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q tests
```

### Frontend Tests & Build
```powershell
cd frontend
npm test
npm run build
```

### Evaluation & Backup Restore
```powershell
cd backend
.\.venv\Scripts\python.exe -m app.evaluate
.\.venv\Scripts\python.exe -m app.backup restore 'D:\path\to\backup.zip'
```

---

## Sample Synthetic Test Case

To run a complete end-to-end check (2-page native PDF, scanned PNG for OCR, and plain text Discharge Summary covering all 5 discrepancy rules), upload the sample files from [`examples/complete-system-check/`](examples/complete-system-check):

1. `01_Admission_Note_CASE-2026-SYSCHECK.pdf` → **Admission note**
2. `02_Medication_List_CASE-2026-SYSCHECK.png` → **Medication list**
3. `03_Discharge_Summary_CASE-2026-SYSCHECK.txt` → **Discharge summary**
4. `03_Discharge_Summary_CASE-2026-SYSCHECK_Corrected.txt` → Upload via **Replace** to test automatic finding retirement and case finalization.

---

## Disclaimer

Intended solely for synthetic clinical test data and academic/demonstration purposes. Never upload real Protected Health Information (PHI) or use outputs for patient care decisions.
