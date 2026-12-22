"""FastAPI entrypoint for CAMPUSGPT academic regulations RAG assistant."""

from __future__ import annotations

import json
import logging
import time
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from config import settings
from ingest import discover_pdfs
from rag_pipeline import RAGPipeline
from schemas import (
    AskRequest,
    AskResponse,
    DocumentInfo,
    DocumentsResponse,
    FeedbackRequest,
    HealthResponse,
    ReindexResponse,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger(__name__)

rag = RAGPipeline()


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    rag.initialize()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Hybrid RAG API for university academic regulations using PyMuPDF, pdfplumber, "
        "all-MiniLM-L6-v2, FAISS CPU, BM25 (RRF), and Google Gemini."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_page_count(pdf_path: Path) -> int:
    try:
        try:
            import pymupdf as fitz
        except ImportError:
            import fitz

        with fitz.open(pdf_path) as doc:
            return len(doc)
    except Exception:
        return 0


@app.get("/", tags=["System"])
def root() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "version": settings.app_version,
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health", response_model=HealthResponse, tags=["System"])
def health() -> HealthResponse:
    available_pdfs = [p.name for p in discover_pdfs(settings.data_dir)]
    indexed_docs = sorted({c.get("document", "") for c in rag.vector_store.chunks if c.get("document")})
    is_healthy = rag.vector_store.is_loaded and rag.gemini_configured

    details: list[str] = []
    if not available_pdfs:
        details.append("No PDF files found in backend/data/.")
    if not rag.vector_store.is_loaded:
        details.append("FAISS index is not built yet. Run POST /api/reindex or `python ingest.py`.")
    if not rag.gemini_configured:
        details.append("GEMINI_API_KEY is not configured in backend/.env.")

    return HealthResponse(
        status="ok" if is_healthy else "degraded",
        rag_initialized=rag.initialized,
        index_loaded=rag.vector_store.is_loaded,
        gemini_configured=rag.gemini_configured,
        embedding_model=settings.embedding_model,
        gemini_model=settings.gemini_model,
        total_chunks=len(rag.vector_store.chunks),
        documents_indexed=indexed_docs,
        documents_available=available_pdfs,
        detail=" ".join(details) if details else "All RAG components ready.",
    )


@app.get("/api/documents", response_model=DocumentsResponse, tags=["Documents"])
def list_documents() -> DocumentsResponse:
    pdfs = discover_pdfs(settings.data_dir)
    chunk_counts = Counter(c.get("document", "") for c in rag.vector_store.chunks)

    docs: list[DocumentInfo] = []
    for pdf_path in pdfs:
        count = chunk_counts.get(pdf_path.name, 0)
        docs.append(
            DocumentInfo(
                filename=pdf_path.name,
                size_bytes=pdf_path.stat().st_size,
                page_count=_get_page_count(pdf_path),
                chunk_count=count,
                indexed=count > 0,
                url=f"/api/documents/{quote(pdf_path.name)}",
            )
        )

    return DocumentsResponse(
        documents=docs,
        total_documents=len(docs),
        total_chunks=len(rag.vector_store.chunks),
    )


@app.get("/api/documents/{filename}", tags=["Documents"])
def serve_document(filename: str) -> FileResponse:
    """Serve an uploaded PDF safely for the in-app PDF.js citation viewer."""
    safe_name = Path(filename).name
    if safe_name != filename or not safe_name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Invalid PDF filename.")

    pdf_path = (settings.data_dir / safe_name).resolve()
    data_root = settings.data_dir.resolve()
    if data_root not in pdf_path.parents or not pdf_path.is_file():
        raise HTTPException(status_code=404, detail=f"Document '{safe_name}' not found.")

    return FileResponse(
        path=pdf_path,
        media_type="application/pdf",
        filename=safe_name,
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )


@app.post("/api/ask", response_model=AskResponse, tags=["RAG"])
def ask_question(payload: AskRequest) -> AskResponse:
    try:
        return rag.answer(
            question=payload.question,
            history=payload.history,
            document_filter=payload.document_filter,
            top_k=payload.top_k,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled error in /api/ask: %s", exc)
        raise HTTPException(status_code=500, detail=f"Failed to answer question: {exc}") from exc


@app.post("/api/ask/stream", tags=["RAG"])
def ask_question_stream(payload: AskRequest) -> StreamingResponse:
    """Server-Sent Events streaming endpoint for real-time answer rendering."""
    generator = rag.stream_answer(
        question=payload.question,
        history=payload.history,
        document_filter=payload.document_filter,
        top_k=payload.top_k,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/reindex", response_model=ReindexResponse, tags=["Admin"])
def reindex_documents(x_admin_key: str | None = Header(default=None)) -> ReindexResponse:
    """Reprocess all PDFs in backend/data/ and rebuild the FAISS + BM25 indexes."""
    if settings.admin_api_key and x_admin_key != settings.admin_api_key:
        raise HTTPException(status_code=401, detail="Invalid or missing X-Admin-Key header.")

    try:
        result = rag.reindex()
        return ReindexResponse(**result)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Reindexing failed: %s", exc)
        raise HTTPException(status_code=500, detail=f"Reindexing failed: {exc}") from exc


@app.post("/api/feedback", tags=["Feedback"])
def submit_feedback(payload: FeedbackRequest) -> dict[str, str]:
    """Append local JSONL feedback record for hackathon demo quality review."""
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    log_path = settings.storage_dir / "feedback.jsonl"
    record = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        **payload.model_dump(),
    }
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    return {"status": "recorded"}
