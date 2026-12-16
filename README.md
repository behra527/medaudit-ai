# MedAudit AI — Local-First Clinical Document Quality Assurance Platform

**Privacy-Preserving Clinical Document Auditing, Cross-Document Discrepancy Detection, Evidence Traceability & Human-Governed AI Review**

\<p align="center">   \<img src="[https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white](https://img.shields.io/badge/Python-3.12-3776AB?logo=python\&logoColor=white)" alt="Python 3.12" />   \<img src="[https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi\&logoColor=white)" alt="FastAPI" />   \<img src="[https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black](https://img.shields.io/badge/React-19-61DAFB?logo=react\&logoColor=black)" alt="React 19" />   \<img src="[https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript\&logoColor=white)" alt="TypeScript" />   \<img src="[https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite\&logoColor=white)" alt="Vite" />   \<img src="[https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss\&logoColor=white)" alt="Tailwind CSS" />   \<img src="[https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql\&logoColor=white)" alt="PostgreSQL" />   \<img src="[https://img.shields.io/badge/Vector_Search-FAISS-0467DF](https://img.shields.io/badge/Vector_Search-FAISS-0467DF)" alt="FAISS" />   \<img src="[https://img.shields.io/badge/Local_LLM-Ollama-111827](https://img.shields.io/badge/Local_LLM-Ollama-111827)" alt="Ollama" />   \<img src="[https://img.shields.io/badge/OCR-Tesseract-2E7D32](https://img.shields.io/badge/OCR-Tesseract-2E7D32)" alt="Tesseract OCR" /> \</p>

> **Important Safety Notice**
>
> MedAudit AI is designed strictly for synthetic clinical records, academic research, and demonstration workflows. It does not provide medical advice, diagnoses, prescribing recommendations, or autonomous clinical decisions. It is not a certified medical device. All discrepancy findings require human review.

---

## Table of Contents

- [Overview](#overview)
- [Core Capabilities](#core-capabilities)
  - [Role-Based Access Control](#1-role-based-access-control)
  - [Multi-Format Document Processing](#2-multi-format-document-processing)
  - [Clinical NLP and Discrepancy Detection](#3-deterministic-clinical-nlp--discrepancy-detection)
  - [Grounded Local RAG](#4-grounded-local-rag)
  - [Multi-Agent Audit Pipeline](#5-six-stage-sequential-multi-agent-audit)
  - [Medical Knowledge Graph](#6-medical-knowledge-graph)
  - [Documentation Completeness](#7-documentation-completeness-rules)
  - [Audit Trail and Reporting](#8-immutable-audit-trail--versioned-reporting)
- [Architecture and System Design](#architecture--system-design)
- [Screenshots](#screenshots--application-interface)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Installation and Local Development](#installation--local-development)
- [Testing and Evaluation](#testing--evaluation)
- [Privacy, Security and Clinical Safety](#privacy-security--clinical-safety)
- [Engineering Principles](#engineering-principles)
- [Project Scope and Limitations](#project-scope--limitations)
- [License](#license)
- [Author](#author)

---

## Overview

**MedAudit AI** is a privacy-preserving, local-first clinical document quality assurance platform designed to identify documentation inconsistencies across multiple clinical records belonging to an isolated patient case.

The platform cross-references three primary clinical document types:

- Admission Notes
- Medication Lists
- Discharge Summaries

It combines deterministic clinical information extraction, rule-based discrepancy detection, local semantic retrieval, evidence-grounded language model assistance, and a six-stage sequential multi-agent audit pipeline.

Unlike conventional document processing systems that produce isolated extraction results, MedAudit AI establishes explicit provenance between every extracted clinical fact, discrepancy finding, knowledge graph statement, and retrieval-augmented answer.

Each evidence reference is anchored to:

- Source document ID
- Document page number
- Exact character offsets (`startOffset` and `endOffset`)
- Extracted source text

This enables reviewers to navigate from an identified discrepancy directly to the original document evidence.

The platform prioritizes privacy, deterministic validation, source traceability, and human-controlled review over unrestricted AI-generated clinical interpretation.

## Core Capabilities

### 1. Role-Based Access Control

Separate application portals provide controlled access to clinical auditing and administrative operations.

**Clinical Reviewer Portal**

- Patient case workspace
- Clinical document uploads
- OCR verification and sign-off
- Cross-document discrepancy review
- Source evidence inspection
- Grounded clinical document Q&A
- Knowledge graph visualization
- Audit report generation

**Administrator Portal**

- User onboarding and recovery codes
- Model registry management
- RAG and deterministic rule evaluation
- Runtime configuration
- Operational analytics
- Encrypted and zipped backup management

### 2. Multi-Format Document Processing

Supports the following document formats:

| Format     | Processing                                      |
| ---------- | ----------------------------------------------- |
| PDF        | Native text extraction and scanned-document OCR |
| TXT        | UTF-8 text extraction                           |
| PNG        | Offline OCR                                     |
| JPG / JPEG | Offline OCR                                     |

**Additional processing capabilities:**

- SHA-256 document deduplication.
- Document version replacement.
- Automatic retirement of findings associated with superseded documents.
- Background document-processing jobs.
- Offline Tesseract OCR.
- Word-confidence and OCR line metrics.
- Mandatory human OCR verification before finalization.

### 3. Deterministic Clinical NLP & Discrepancy Detection

The Clinical NLP Engine (`v4`) extracts structured clinical information and performs rule-based cross-document comparisons.

**Extracted information**

- Medications
- Medication dosages and units
- Administration frequencies
- Allergies
- Diagnoses
- Laboratory values
- Vital signs
- Follow-up instructions

**Normalization examples**

| Input     | Canonical Representation            |
| --------- | ----------------------------------- |
| `500 mcg` | Normalized mass quantity            |
| `0.5 mg`  | Equivalent normalized mass quantity |
| `qd`      | `once daily`                        |

Normalization enables more consistent comparison of clinical statements.

**Supported discrepancy categories**

| Category             | Description                                 |
| -------------------- | ------------------------------------------- |
| `dose_mismatch`      | Inconsistent medication dosage              |
| `frequency_mismatch` | Inconsistent medication frequency           |
| `allergy_conflict`   | Conflicting allergy documentation           |
| `omitted_medication` | Medication missing from a relevant document |
| `missing_followup`   | Missing follow-up documentation             |

The discrepancy engine uses deterministic rules rather than delegating these comparisons to unrestricted LLM interpretation.

### 4. Grounded Local RAG

MedAudit AI implements case-scoped retrieval-augmented generation using local embedding and language model infrastructure.

**Retrieval stack**

- FAISS `IndexFlatIP` for vector similarity search.
- Ollama for local model inference.
- `nomic-embed-text` for embeddings.
- `qwen3.5:2b` for local answer synthesis.

**Grounding and safety controls**

- Patient-case-scoped semantic retrieval.
- Source-linked retrieval results.
- Document and page-level citations.
- Exact evidence-offset traceability.
- Extractive answer synthesis.
- Abstention when sufficient supporting evidence is unavailable.
- Restrictions against prescribing and dosing advice.
- Prompt-injection override protection.

The RAG assistant supports document understanding and evidence retrieval, not independent clinical decision-making.

### 5. Six-Stage Sequential Multi-Agent Audit

A structured six-stage pipeline coordinates document extraction, retrieval, deterministic discrepancy analysis, evidence verification, prioritization, and reporting.

The pipeline preserves source provenance and validates citation and offset integrity before presenting findings to human reviewers.

### 6. Medical Knowledge Graph

Generates source-linked knowledge graph representations from extracted clinical facts.

Graph relationships retain document provenance, enabling reviewers to inspect the underlying source evidence.

The knowledge graph represents documented information and does not independently establish clinical causality.

### 7. Documentation Completeness Rules

Evaluates declarative documentation rules to identify missing or incomplete documentation elements.

These checks focus on documentation completeness rather than clinical diagnosis or treatment recommendations.

### 8. Immutable Audit Trail & Versioned Reporting

Provides traceability across document processing and clinical review operations.

- Persisted review decisions.
- Auditable workflow events.
- Document and finding version tracking.
- Versioned PDF audit reports.
- SHA-256 report checksums.
- Report generation through ReportLab.

---

# Architecture & System Design

## 1. High-Level System Architecture

MedAudit AI uses a modular architecture separating presentation, application services, persistence, background processing, local AI infrastructure, and reporting.

```mermaid
flowchart TB
    subgraph PRESENTATION["Presentation Layer"]
        UI["React 19 + TypeScript + Vite"]
        REVIEWER["Clinical Reviewer Portal"]
        ADMIN["Administrator Portal"]

        UI --> REVIEWER
        UI --> ADMIN
    end

    subgraph APPLICATION["Application Layer"]
        API["FastAPI REST API"]
        AUTH["Authentication & RBAC"]
        CASES["Case Management"]
        DOCS["Document Management"]
        AUDIT["Audit Orchestration"]

        API --> AUTH
        API --> CASES
        API --> DOCS
        API --> AUDIT
    end

    subgraph PROCESSING["Processing Layer"]
        WORKER["Background Worker"]
        OCR["Document Extraction & OCR"]
        NLP["Clinical NLP v4"]
        AGENTS["Six-Stage Audit Pipeline"]
        RULES["Documentation Rules"]

        WORKER --> OCR
        OCR --> NLP
        NLP --> AGENTS
        AGENTS --> RULES
    end

    subgraph PERSISTENCE["Persistence Layer"]
        DB[("PostgreSQL / SQLite")]
        FAISS[("Per-Case FAISS Vector Index")]
        EVENTS["Audit Events & Review History"]
        REPORTS["Versioned Report Metadata"]
    end

    subgraph LOCAL_AI["Local AI Infrastructure"]
        OLLAMA["Ollama Runtime"]
        EMBED["nomic-embed-text"]
        LLM["qwen3.5:2b"]
        OLLAMA --> EMBED
        OLLAMA --> LLM
    end

    subgraph OUTPUT["Output Layer"]
        PDF["ReportLab PDF Engine"]
        GRAPH["Medical Knowledge Graph"]
        QA["Grounded Document Q&A"]
    end

    UI <-->|HTTPS / REST| API
    API <--> DB
    API --> WORKER
    WORKER <--> DB
    AGENTS <--> FAISS
    AGENTS <--> OLLAMA
    API --> EVENTS
    API --> REPORTS
    AUDIT --> PDF
    AGENTS --> GRAPH
    AGENTS --> QA
```

### Architecture Responsibilities

| Layer            | Responsibility                                                             |
| ---------------- | -------------------------------------------------------------------------- |
| Presentation     | Reviewer and administrator interfaces                                      |
| API              | Authentication, authorization, case management, and workflow orchestration |
| Processing       | Document extraction, OCR, clinical NLP, and discrepancy detection          |
| Persistence      | Cases, documents, findings, jobs, and audit events                         |
| Vector Retrieval | Case-scoped FAISS semantic indexing                                        |
| Local AI         | Embedding generation and grounded answer synthesis                         |
| Reporting        | Versioned PDF audit reports and evidence presentation                      |

## 2. Clinical Document Processing Pipeline

The ingestion pipeline supports native text extraction and scanned-document OCR.

```mermaid
flowchart TD
    A["Clinical Document Upload"] --> B["Format & File Validation"]
    B --> C["SHA-256 Deduplication"]
    C --> D{"Document Already Exists?"}

    D -->|Yes| E["Existing Document / Deduplication Handling"]
    D -->|No| F["Background Processing Job"]

    F --> G{"Scanned or Image-Based?"}

    G -->|Yes| H["Offline Tesseract OCR"]
    G -->|No| I["Native Text Extraction"]

    H --> J["Text & Page Normalization"]
    I --> J

    J --> K["Clinical NLP v4"]
    K --> L["Structured Clinical Facts"]
    L --> M["Evidence Spans & Source Offsets"]
    M --> N["Persist Document Processing Results"]
    N --> O["Cross-Document Discrepancy Engine"]
    O --> P["Reviewer Workspace"]
```

### Document Evidence Model

Every extracted clinical statement retains its relationship to the original document.

```mermaid
flowchart LR
    DOC["Source Document"] --> PAGE["Document Page"]
    PAGE --> TEXT["Extracted Text"]
    TEXT --> SPAN["Evidence Span"]
    SPAN --> FACT["Structured Clinical Fact"]
    FACT --> FINDING["Discrepancy Finding"]
    FINDING --> REVIEW["Human Review Decision"]
```

Evidence references use the following conceptual structure:

| Field         | Purpose                        |
| ------------- | ------------------------------ |
| `documentId`  | Identifies the source document |
| `pageNumber`  | Identifies the source page     |
| `startOffset` | Starting character position    |
| `endOffset`   | Ending character position      |
| `text`        | Exact extracted evidence       |

This structure allows reviewers to inspect the original context supporting each finding.

## 3. Six-Stage Hybrid Multi-Agent Audit

The sequential audit pipeline combines deterministic processing, semantic retrieval, evidence validation, and human review preparation.

```mermaid
flowchart TD
    START["Clinical Case Ready for Audit"]

    subgraph PIPELINE["Sequential Multi-Agent Audit"]
        S1["01 — Extraction Agent"]
        S2["02 — Retrieval Agent"]
        S3["03 — Discrepancy Agent"]
        S4["04 — Verification Agent"]
        S5["05 — Prioritization Agent"]
        S6["06 — Reporting Agent"]

        S1 --> S2
        S2 --> S3
        S3 --> S4
        S4 --> S5
        S5 --> S6
    end

    START --> S1

    S1 --> E1["Extracted Facts & Evidence Spans"]
    S2 --> E2["FAISS Retrieval & Local Q&A"]
    S3 --> E3["Deterministic Cross-Document Findings"]
    S4 --> E4["Citation & Offset Integrity"]
    S5 --> E5["Attention-First Review Ordering"]
    S6 --> E6["Review Blockers & Human Handoff"]
```

### Stage Responsibilities

| Stage | Agent                | Responsibility                                                |
| ----- | -------------------- | ------------------------------------------------------------- |
| 01    | Extraction Agent     | Extract clinical facts, evidence spans, and pending OCR items |
| 02    | Retrieval Agent      | Perform case-scoped FAISS retrieval and local Q&A             |
| 03    | Discrepancy Agent    | Compare normalized clinical facts using deterministic rules   |
| 04    | Verification Agent   | Validate source pages, offsets, and citation integrity        |
| 05    | Prioritization Agent | Order findings for attention-first review                     |
| 06    | Reporting Agent      | Prepare blockers, findings, and human review handoff          |

The six stages form a sequential audit orchestration pipeline; their outputs are subject to source-integrity checks and human review.

## 4. Human-Governed Clinical Review & Finalization

MedAudit AI does not automatically finalize clinical documentation findings.

Every review follows explicit evidence verification and human decision gates.

```mermaid
flowchart TD
    A["Clinical Documents Processed"]
    A --> B["Findings Generated"]
    B --> C["Reviewer Inspects Evidence Pairs"]
    C --> D["Review OCR Verification"]
    D --> E{"All Required Gates Cleared?"}

    E -->|No| F["Pending Review / Additional Verification"]
    F --> C

    E -->|Yes| G{"Finding Resolution"}

    G -->|Record Decision| H["Expected Change / Not Applicable"]
    G -->|Corrected Document| I["Upload New Document Version"]

    I --> J["Supersede Previous Version"]
    J --> K["Retire Superseded Findings"]

    H --> L["All Required Items Resolved"]
    K --> L

    L --> M["Finalize Case"]
    M --> N["Generate Versioned PDF Audit Report"]
```

### Review and Finalization Controls

- Human verification of OCR-derived text.
- Side-by-side source evidence inspection.
- Explicit discrepancy resolution decisions.
- Corrected document version management.
- Automatic retirement of superseded findings.
- Finalization only after required review gates are cleared.
- Versioned PDF report generation.

---

# Screenshots & Application Interface

The following screenshots illustrate the primary application workflows.

### 1. Clinical Reviewer Dashboard



### 2. Discrepancy Findings — Source Evidence Comparison



### 3. Medical AI Assistant — Grounded Local RAG



### 4. Multi-Agent Clinical Audit Pipeline



### 5. Medical Knowledge Graph — Evidence Provenance



### 6. Administrator Operations Dashboard



---

# Technology Stack

## Backend & API

| Technology    | Purpose                                            |
| ------------- | -------------------------------------------------- |
| Python 3.12   | Backend implementation                             |
| FastAPI       | REST API and application services                  |
| SQLAlchemy    | Database access and ORM                            |
| Alembic       | Database schema migrations                         |
| PostgreSQL 16 | Primary relational database                        |
| SQLite        | Alternative supported local database configuration |
| Pytest        | Backend testing                                    |

## Frontend

| Technology     | Purpose                                |
| -------------- | -------------------------------------- |
| React 19       | Component-based UI                     |
| TypeScript     | Static typing                          |
| Vite           | Frontend development and build tooling |
| Tailwind CSS 4 | Styling and UI composition             |
| Playwright     | Browser acceptance testing             |

## AI, NLP & Retrieval

| Technology                    | Purpose                              |
| ----------------------------- | ------------------------------------ |
| FAISS                         | Local vector similarity search       |
| Ollama                        | Local LLM and embedding runtime      |
| qwen3.5:2b                    | Local answer synthesis               |
| nomic-embed-text              | Semantic embedding generation        |
| Deterministic Clinical NLP v4 | Structured clinical fact extraction  |
| Rule Engine                   | Cross-document discrepancy detection |

## Document Processing & Reporting

| Technology    | Purpose                                     |
| ------------- | ------------------------------------------- |
| PyMuPDF       | PDF text extraction                         |
| Tesseract OCR | Offline image and scanned-document OCR      |
| SHA-256       | Document deduplication and report integrity |
| ReportLab     | PDF audit report generation                 |

---

# Project Structure

```text
MedAudit_AI/
│
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── clinical.py
│   │   ├── clinical_nlp.py
│   │   ├── ocr.py
│   │   ├── knowledge_rules.py
│   │   ├── agent_audit.py
│   │   ├── reporting.py
│   │   ├── db.py
│   │   └── security.py
│   │
│   ├── alembic/
│   ├── evaluation/
│   ├── scripts/
│   └── tests/
│
├── frontend/
│   ├── public/
│   ├── scripts/
│   ├── src/
│   └── tests/
│
├── examples/
│
├── docs/
│   └── screenshots/
│       ├── 01-clinical-dashboard.png
│       ├── 02-discrepancy-findings.png
│       ├── 03-medical-ai-assistant.png
│       ├── 04-multi-agent-audit.png
│       ├── 05-knowledge-graph.png
│       └── 06-admin-dashboard.png
│
├── compose.yaml
├── setup.ps1
└── start.ps1
```

*The structure represents the supplied project layout. Adjust entries if the actual implementation changes.*

---

# Installation & Local Development

MedAudit AI is designed for local-first execution with offline document processing and local AI inference.

## Prerequisites

| Dependency     | Requirement                                       | Purpose                     |
| -------------- | ------------------------------------------------- | --------------------------- |
| Python         | 3.12                                              | Backend                     |
| Node.js        | Compatible with frontend dependencies             | Frontend                    |
| npm            | Installed with Node.js                            | Dependency management       |
| Docker Desktop | Required by the supplied PostgreSQL Compose setup | Database                    |
| Tesseract OCR  | Optional                                          | Scanned document extraction |
| Ollama         | Optional                                          | Local RAG and AI Q&A        |
| PostgreSQL     | 16                                                | Primary database            |

**Optional integrations:** Tesseract is required for scanned document OCR. Ollama is required for local semantic retrieval and Q&A.

## 1. Clone the Repository

```powershell
git clone https://github.com/YOUR_USERNAME/MedAudit_AI.git

cd MedAudit_AI
```

Replace `YOUR_USERNAME` with the actual GitHub account or organization.

## 2. First-Time Setup

Run PowerShell with the required execution permissions:

```powershell
Set-ExecutionPolicy -Scope Process Bypass

.\setup.ps1 -Model 'qwen3.5:2b' -EmbeddingModel 'nomic-embed-text'
```

The setup script performs the configured initial environment setup, including:

- Backend virtual environment and dependencies.
- Frontend dependency installation.
- PostgreSQL startup.
- Database migration execution.
- Frontend production build.
- Backend environment configuration.
- Generation of `MEDAUDIT_SETUP_CODE`.

## 3. Start the Application

```powershell
.\start.ps1
```

The application is available at:

```text
http://127.0.0.1:8000
```

Interactive API documentation:

```text
http://127.0.0.1:8000/docs
```

## 4. Development Mode

Run the backend and frontend separately for development.

**Backend Terminal**

```powershell
cd backend

.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Frontend Terminal**

```powershell
cd frontend

npm run dev
```

Frontend development server:

```text
http://127.0.0.1:5173
```

The Vite development server proxies `/api` requests to FastAPI.

---

# Testing & Evaluation

MedAudit AI includes backend tests, frontend tests, browser acceptance tests, and evaluation fixtures.

## Backend Test Suite

```powershell
cd backend

.\.venv\Scripts\python.exe -m pytest -q tests
```

## Frontend Unit Tests

```powershell
cd frontend

npm test
```

## Frontend Production Build

```powershell
npm run build
```

## Browser Acceptance Tests

The Playwright browser acceptance suite is maintained under:

```text
frontend/scripts/
```

Run it using the corresponding scripts and dependencies configured in the frontend project.

## RAG & Rule Evaluation

Deterministic rule and RAG evaluation fixtures are maintained under:

```text
backend/evaluation/
```

Run the configured evaluation entry point:

```powershell
cd backend

.\.venv\Scripts\python.exe -m app.evaluate
```

## Backup & Restore

The application provides backup and restore functionality through its backend backup module.

Example restore command:

```powershell
cd backend

.\.venv\Scripts\python.exe -m app.backup restore "D:\path\to\backup.zip"
```

Use only trusted backups and follow the application's configured encryption and recovery procedures.

---

# Privacy, Security & Clinical Safety

Privacy and evidence traceability are core architectural requirements.

### Local-First Processing

- Document extraction uses local processing components.
- Tesseract OCR operates offline.
- Ollama provides local model inference.
- FAISS stores case-scoped semantic retrieval indexes.
- Clinical document Q&A uses retrieved source evidence.

### Access Control

- Separate administrator and clinical reviewer roles.
- Protected application portals.
- Controlled user onboarding.
- Administrator-managed model and runtime configuration.

### Evidence Integrity

- SHA-256 document identification.
- Document version tracking.
- Exact source-document references.
- Page-level provenance.
- Character-offset validation.
- Versioned audit reports and checksums.

### Clinical Safety Boundaries

- No autonomous diagnosis.
- No prescribing recommendations.
- No medication dosing advice.
- No autonomous clinical decisions.
- No unrestricted LLM-generated discrepancy decisions.
- Human OCR verification and discrepancy review.
- Prompt-injection resistance and abstention guardrails.

### Synthetic Data Only

This project is intended for synthetic clinical records, academic research, and demonstrations.

Do not upload real patient information or protected health information unless the deployment has undergone the appropriate privacy, security, regulatory, and organizational reviews.

---

# Engineering Principles

MedAudit AI is built around the following engineering principles:

1. **Privacy by design:** Prefer local document processing and local model inference.
2. **Evidence-first architecture:** Every clinical fact and finding should retain source provenance.
3. **Deterministic validation:** Use explicit rules for supported discrepancy categories.
4. **Human governance:** Clinical reviewers retain control over final decisions.
5. **Case isolation:** Keep semantic retrieval scoped to the relevant patient case.
6. **Traceable document versions:** Preserve relationships between source documents and their findings.
7. **Controlled AI assistance:** Restrict LLM use to grounded retrieval and supported synthesis.
8. **Auditability:** Maintain review history and versioned reporting.
9. **Fail-safe processing:** Do not treat missing evidence or pending OCR verification as successful review.
10. **Modular architecture:** Separate extraction, NLP, retrieval, audit orchestration, persistence, and reporting.

---

# Project Scope & Limitations

MedAudit AI is a document quality assurance and research platform.

Its scope includes:

- Clinical document ingestion.
- Structured clinical fact extraction.
- Cross-document discrepancy identification.
- Evidence-linked semantic retrieval.
- Documentation completeness checks.
- Human-governed audit workflows.
- Versioned audit report generation.

It does not establish the clinical correctness of a treatment plan, replace healthcare professionals, or make autonomous treatment decisions.

Its outputs are documentation review findings and evidence references, not clinical diagnoses.

---

# License

Add the appropriate open-source or proprietary license before public distribution.

---

# Author

**Muhammad Behram Hassan**

AI Engineer | Senior AI Engineer | AI/ML Solutions Architect | Generative AI Engineer

Focused on production-grade AI systems, LLM applications, multi-agent architectures, retrieval-augmented generation, and intelligent automation.

---

\<p align="center">
&#x20; \<strong>MedAudit AI\</strong>\<br/>
&#x20; Making Clinical Documentation More Traceable, Auditable, and Consistent.
\</p>
