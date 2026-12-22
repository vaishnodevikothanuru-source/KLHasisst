# CAMPUSGPT — AI Academic Intelligence Assistant

**Your Academic Regulations. Simplified by AI.**

CAMPUSGPT is a full-stack Retrieval-Augmented Generation (RAG) web application that transforms lengthy university academic regulation PDFs into an accurate, conversational assistant with verifiable page-level citations and an integrated PDF viewer.

---

## Problem Statement

Students frequently struggle to interpret dense academic regulation handbooks covering attendance exemptions, grading rules, semester credit limits, Honors/Minor eligibility, malpractice penalties, and branch transfers. Generic LLMs hallucinate rules that belong to other universities.

## Solution

CAMPUSGPT answers natural-language student questions **exclusively** from the uploaded official PDF documents using a hybrid retrieval pipeline (FAISS semantic search + BM25 keyword search fused with Reciprocal Rank Fusion), a strict anti-hallucination prompt powered by Google Gemini (`google-genai`), and deterministic metadata-backed citations that open the exact PDF page.

---

## Architecture

```mermaid
flowchart TD
    A["Uploaded PDFs (KLH_Document.pdf)"] --> B["PyMuPDF Page Text + Headings & pdfplumber Tables"]
    B --> C["Semantic-Aware Chunking (400-600 tokens, 50-80 overlap)"]
    C --> D["Sentence Transformers (all-MiniLM-L6-v2)"]
    D --> E["FAISS CPU IndexFlatIP (Cosine Similarity)"]
    C --> F["BM25Okapi Keyword Index"]
    C --> G["chunks_metadata.json (page, section, doc, snippet)"]

    Q["Student Question"] --> H["Hybrid Retriever"]
    H --> E
    H --> F
    E --> I["Reciprocal Rank Fusion (Top 4-5 Chunks)"]
    F --> I
    I --> J{"Relevance Gate"}
    J -->|Below Threshold| K["Refusal: Not available in uploaded regulations"]
    J -->|Relevant| L["Strict Anti-Hallucination Prompt + Gemini (google-genai)"]
    G --> M["Deterministic Citations (Doc, Section, Page)"]
    L --> N["React + Vite + Tailwind UI (SSE Streaming + Markdown)"]
    M --> N
    N --> O["In-App PDF.js Viewer (Opens Cited Page)"]
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React.js, Vite, Tailwind CSS, Lucide React, Axios, React Markdown (`remark-gfm`), PDF.js (`pdfjs-dist`) |
| **Backend** | Python 3.11+, FastAPI, Uvicorn, Pydantic, Python-dotenv |
| **PDF Processing** | PyMuPDF (`fitz`) for page-wise text/headings, `pdfplumber` for structured Markdown tables |
| **Embeddings & Retrieval** | Sentence Transformers (`all-MiniLM-L6-v2`), FAISS CPU (`IndexFlatIP`), BM25 (`rank-bm25`), Reciprocal Rank Fusion (RRF) |
| **Generation** | Google Gemini API via the official `google-genai` Python SDK |
| **Deployment** | Vercel (frontend) & Render (backend), plus full local execution |

---

## Project Structure

```text
campusgpt/
├── backend/
│   ├── main.py               # FastAPI routes & CORS/lifespan setup
│   ├── config.py             # Environment-based settings
│   ├── ingest.py             # PDF ingestion CLI & reusable pipeline
│   ├── pdf_processor.py      # PyMuPDF text/heading + pdfplumber table extractor
│   ├── chunking.py           # Semantic-aware chunking with table preservation
│   ├── embeddings.py         # all-MiniLM-L6-v2 normalized embeddings
│   ├── vector_store.py       # Persisted FAISS IndexFlatIP + metadata JSON
│   ├── retrieval.py          # Hybrid FAISS + BM25 + RRF & evidence indicator
│   ├── rag_pipeline.py       # Orchestration, relevance gate, Gemini streaming
│   ├── prompts.py            # Strict anti-hallucination prompt templates
│   ├── schemas.py            # Pydantic request/response models
│   ├── test_rag.py           # Evaluation script (10 queries + 5 robustness tests)
│   ├── requirements.txt
│   ├── Procfile              # Render start command
│   ├── .env.example
│   ├── data/                 # Place KLH_Document.pdf & Problem Statement PDF here
│   └── storage/              # Persisted faiss.index & chunks_metadata.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Sidebar.jsx
│   │   │   ├── Header.jsx
│   │   │   ├── ChatWindow.jsx
│   │   │   ├── ChatInput.jsx
│   │   │   ├── MessageBubble.jsx
│   │   │   ├── SourceCitation.jsx
│   │   │   ├── PDFViewer.jsx
│   │   │   ├── SuggestedQuestions.jsx
│   │   │   └── LoadingAnimation.jsx
│   │   ├── data/topics.js
│   │   ├── pages/Home.jsx
│   │   ├── services/api.js
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   ├── vite.config.js
│   ├── vercel.json
│   └── .env.example
├── README.md
└── .gitignore
```

---

## Setup & Installation (Local)

### 1. Add Your Official PDFs

Copy your official university PDF(s) into:

```text
campusgpt/backend/data/
```

For example: `campusgpt/backend/data/KLH_Document.pdf`.

### 2. Backend Setup

```bash
cd campusgpt/backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
copy .env.example .env   # On macOS/Linux: cp .env.example .env
```

Edit `backend/.env` and set your Gemini API key:

```env
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

### 3. Build the Persisted Vector Index

```bash
python ingest.py
```

This creates:
- `backend/storage/faiss.index`
- `backend/storage/chunks_metadata.json`
- `backend/storage/ingestion_manifest.json`

The backend loads this persisted index on startup without reprocessing the PDFs.

### 4. Start the FastAPI Server

```bash
uvicorn main:app --reload --port 8000
```

Interactive Swagger docs: `http://127.0.0.1:8000/docs`

### 5. Frontend Setup & Start

Open a second terminal:

```bash
cd campusgpt/frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests automatically to `http://127.0.0.1:8000`.

---

## API Documentation

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health, index status, Gemini configuration, chunk count |
| `GET` | `/api/documents` | Lists available source PDFs, page counts, chunk counts, URLs |
| `GET` | `/api/documents/{filename}` | Streams PDF inline for the PDF.js citation viewer |
| `POST` | `/api/ask` | Full grounded RAG answer with verified citations and retrieval metrics |
| `POST` | `/api/ask/stream` | Server-Sent Events (SSE) streaming variant of `/api/ask` |
| `POST` | `/api/reindex` | Reprocesses PDFs in `backend/data/` and rebuilds FAISS + BM25 (supports optional `X-Admin-Key`) |
| `POST` | `/api/feedback` | Logs thumbs up/down feedback locally to `storage/feedback.jsonl` |

### Sample `POST /api/ask` Response

```json
{
  "answer": "...",
  "sources": [
    {
      "chunk_id": "klh_document_pdf_p12_c4_a1b2c3d4",
      "document": "KLH_Document.pdf",
      "page": 12,
      "section": "Attendance requirements leading to promotion",
      "snippet": "...",
      "chunk_type": "text",
      "semantic_score": 0.71,
      "bm25_score": 8.42,
      "rrf_score": 0.03279
    }
  ],
  "evidence_strength": "high",
  "evidence_note": "Strong retrieval agreement: top semantic similarity 0.71 with keyword confirmation (BM25 8.42).",
  "follow_up_questions": ["..."],
  "out_of_scope": false
}
```

---

## Testing the RAG Pipeline

Once `KLH_Document.pdf` is indexed and `GEMINI_API_KEY` is set:

1. Open `backend/test_rag.py` and verify/update `OFFICIAL_TEST_QUERIES` to match the exact 10 queries from your Problem Statement PDF.
2. Run:

```bash
cd campusgpt/backend
python test_rag.py
```

The script executes all 10 queries plus 5 robustness tests (paraphrased, multi-section, ambiguous, out-of-scope, no-evidence) through the **real** RAG pipeline and writes a full report to `backend/storage/evaluation_report.json`.

---

## Deployment

### Frontend (Vercel)
- Root directory: `campusgpt/frontend`
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`

### Backend (Render)
- Root directory: `campusgpt/backend`
- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
- Environment variables: `GEMINI_API_KEY`, `GEMINI_MODEL`, `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`, optional `ADMIN_API_KEY`.

---

## One-Page Technical Explanation

1. **PDF Processing (`pdf_processor.py`)**: PyMuPDF (`fitz`) reads every page sequentially, preserving 1-indexed original page numbers, repairing soft hyphen breaks, and analyzing font sizes/boldness alongside numbered patterns (`1.2`, `SECTION`, `CLAUSE`) to detect section headings. `pdfplumber` extracts tables separately and formats them as clean Markdown tables so tabular regulations (marks distribution, grade points, credit limits) remain structurally intact. Errors on individual pages are logged without aborting ingestion.
2. **Chunking Strategy (`chunking.py`)**: Text is split within each page along paragraphs and numbered sub-clauses targeting ~480 tokens (max 600) with ~65-token sentence overlap to retain cross-clause context without breaking page provenance. Section headings are prefixed into chunks when missing so both dense and lexical search see section titles. Tables are indexed atomically (splitting oversized tables only at row boundaries while repeating the header row).
3. **Embedding Model (`embeddings.py`)**: Uses Sentence Transformers `all-MiniLM-L6-v2` to produce 384-dimensional, L2-normalized `float32` vectors. Normalization turns FAISS inner-product search into exact cosine similarity.
4. **Vector Database (`vector_store.py`)**: Uses `faiss.IndexFlatIP` persisted to `storage/faiss.index` alongside `storage/chunks_metadata.json`. FastAPI loads the index at startup so PDFs are never re-embedded on restart.
5. **Hybrid Retrieval (`retrieval.py`)**: Runs dense semantic search (FAISS) and sparse keyword search (`BM25Okapi` with lightweight query-only academic synonym expansion so informal phrasing like *"cheat"* or *"copying"* matches *"malpractice"*). Candidate lists are fused via Reciprocal Rank Fusion (`score = Σ 1 / (60 + rank)`), returning the top 5 passages. `evidence_strength` (`high`, `moderate`, `low`, `none`) is computed transparently from cosine similarity, BM25 scores, and cross-retriever agreement—never a fabricated probability.
6. **Prompt Design (`prompts.py`)**: Uses a low-temperature (`0.1`) system prompt enforcing exclusive reliance on retrieved passages, explicit inclusion of exceptions and thresholds, clarification on ambiguous queries, and exact refusal (`"This information is not available in the uploaded academic regulations."`) when unsupported.
7. **Citation Mechanism (`rag_pipeline.py`)**: Citations are **never** generated by Gemini. They are constructed deterministically from the retrieved chunk metadata (`document`, `page`, `section`, `snippet`, and scores) and rendered as clickable chips that open PDF.js directly at the cited page.
8. **Hallucination Prevention**: Combines (a) a pre-generation relevance gate that refuses out-of-scope queries before calling Gemini, (b) strict negative-constraint system prompting, (c) prohibition on LLM-authored page numbers, and (d) expandable raw evidence snippets so students and judges can verify every claim against the source PDF.

---

## Limitations

- **Scanned image-only PDFs**: PyMuPDF/pdfplumber require selectable text; scanned PDFs need OCR preprocessing.
- **No pre-uploaded PDFs in repo**: Add `KLH_Document.pdf` to `backend/data/` and run `python ingest.py` before querying.
- **Cold-start memory**: Free-tier hosting may take several seconds to load `all-MiniLM-L6-v2` on initial startup.
- **Local history**: Conversation history is stored in browser `localStorage` rather than a multi-user database.
