"""Pydantic schemas for API requests and responses."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class AskRequest(BaseModel):
    """Request payload for /api/ask and /api/ask/stream."""

    question: str = Field(..., min_length=2, max_length=2000, description="Student's academic regulation question")
    history: list[dict[str, str]] = Field(
        default_factory=list,
        max_length=12,
        description="Optional short conversation history for follow-up disambiguation",
    )
    document_filter: str | None = Field(
        default=None,
        description="Optional source document filename filter",
    )
    top_k: int | None = Field(
        default=None,
        ge=1,
        le=10,
        description="Optional override for number of retrieved passages",
    )

    @field_validator("question")
    @classmethod
    def strip_question(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Question must contain at least 2 non-whitespace characters.")
        return cleaned


class SourceCitation(BaseModel):
    """Verifiable citation constructed deterministically from retrieved chunk metadata."""

    chunk_id: str
    document: str
    page: int
    section: str
    snippet: str = Field(..., description="Retrieved passage text backing this citation")
    chunk_type: Literal["text", "table", "mixed"] = "text"
    semantic_score: float = Field(..., description="Cosine similarity score from FAISS")
    bm25_score: float = Field(..., description="Raw BM25 keyword match score")
    rrf_score: float = Field(..., description="Combined Reciprocal Rank Fusion score")


class AskResponse(BaseModel):
    """Response payload for POST /api/ask."""

    answer: str
    sources: list[SourceCitation] = Field(default_factory=list)
    evidence_strength: Literal["high", "moderate", "low", "none"]
    evidence_note: str = Field(
        ...,
        description="Human-readable explanation of retrieval quality (not a calibrated probability)",
    )
    follow_up_questions: list[str] = Field(default_factory=list)
    out_of_scope: bool = False
    model_used: str = ""
    retrieval_time_ms: float = 0.0
    generation_time_ms: float = 0.0


class HealthResponse(BaseModel):
    """Response payload for GET /api/health."""

    status: Literal["ok", "degraded"]
    rag_initialized: bool
    index_loaded: bool
    gemini_configured: bool
    embedding_model: str
    gemini_model: str
    total_chunks: int
    documents_indexed: list[str] = Field(default_factory=list)
    documents_available: list[str] = Field(default_factory=list)
    detail: str = ""


class DocumentInfo(BaseModel):
    """Metadata for an available source PDF document."""

    filename: str
    size_bytes: int
    page_count: int
    chunk_count: int
    indexed: bool
    url: str


class DocumentsResponse(BaseModel):
    """Response payload for GET /api/documents."""

    documents: list[DocumentInfo]
    total_documents: int
    total_chunks: int


class ReindexResponse(BaseModel):
    """Response payload for POST /api/reindex."""

    status: Literal["success", "no_documents"]
    documents_processed: list[str] = Field(default_factory=list)
    total_pages: int = 0
    total_tables: int = 0
    total_chunks: int = 0
    duration_seconds: float = 0.0
    message: str


class FeedbackRequest(BaseModel):
    """Optional user feedback payload."""

    question: str
    answer_preview: str = ""
    rating: Literal["up", "down"]
    comment: str = ""
