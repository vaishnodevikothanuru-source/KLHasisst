"""End-to-end RAG orchestration pipeline using hybrid retrieval and Google Gemini."""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Generator
from typing import Any

from config import settings
from embeddings import EmbeddingService
from ingest import run_ingestion
from prompts import NOT_AVAILABLE_MESSAGE, SYSTEM_INSTRUCTION, build_rag_prompt
from retrieval import HybridRetriever, RetrievedChunk, assess_evidence_strength
from schemas import AskResponse, SourceCitation
from vector_store import FAISSVectorStore

logger = logging.getLogger(__name__)

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]


_FOLLOW_UP_MARKER = "FOLLOW_UPS:"
_FOLLOW_UP_LINE_RE = re.compile(r"\n?FOLLOW_UPS:\s*(\[.*?\])\s*$", re.DOTALL)


def _safe_stream_end(collected: str) -> int:
    """Return the index up to which streamed text is safe to emit without leaking FOLLOW_UPS:."""
    marker_pos = collected.find(_FOLLOW_UP_MARKER)
    if marker_pos != -1:
        return marker_pos
    max_prefix = min(len(_FOLLOW_UP_MARKER) - 1, len(collected))
    for length in range(max_prefix, 0, -1):
        if collected.endswith(_FOLLOW_UP_MARKER[:length]):
            return len(collected) - length
    return len(collected)


def _extract_follow_ups(raw_text: str) -> tuple[str, list[str]]:
    """Strip optional FOLLOW_UPS JSON trailer from Gemini output."""
    match = _FOLLOW_UP_LINE_RE.search(raw_text)
    if not match:
        return raw_text.strip(), []

    clean_answer = raw_text[: match.start()].strip()
    follow_ups: list[str] = []
    try:
        parsed = json.loads(match.group(1))
        if isinstance(parsed, list):
            follow_ups = [str(item).strip() for item in parsed if str(item).strip()][:3]
    except json.JSONDecodeError:
        logger.debug("Could not parse FOLLOW_UPS JSON: %s", match.group(1))
    return clean_answer, follow_ups


def _build_citations(retrieved: list[RetrievedChunk]) -> list[SourceCitation]:
    """Build deterministic source citations directly from retrieved chunk metadata."""
    citations: list[SourceCitation] = []
    for item in retrieved:
        c = item.chunk
        text = str(c.get("text", "")).strip()
        citations.append(
            SourceCitation(
                chunk_id=str(c.get("chunk_id", "")),
                document=str(c.get("document", "Unknown")),
                page=int(c.get("page", 1)),
                section=str(c.get("section", "General Overview")),
                snippet=text,
                chunk_type=c.get("chunk_type", "text"),
                semantic_score=item.semantic_score,
                bm25_score=item.bm25_score,
                rrf_score=item.rrf_score,
            )
        )
    return citations


class RAGPipeline:
    """Stateful RAG service loaded once on FastAPI startup."""

    def __init__(self) -> None:
        self.embedding_service = EmbeddingService(settings.embedding_model)
        self.vector_store = FAISSVectorStore(settings.faiss_index_path, settings.metadata_path)
        self.retriever = HybridRetriever(
            vector_store=self.vector_store,
            embedding_service=self.embedding_service,
            rrf_k=settings.rrf_k,
            semantic_candidates=settings.semantic_candidates,
            bm25_candidates=settings.bm25_candidates,
        )
        self._gemini_client = None
        self.initialized = False

    def initialize(self) -> None:
        """Load persisted FAISS index if available and build in-memory BM25 index."""
        loaded = self.vector_store.load()
        if loaded:
            self.retriever.build_bm25_index()
        self.initialized = True
        logger.info(
            "RAGPipeline initialized (index_loaded=%s, chunks=%d, gemini_configured=%s)",
            self.vector_store.is_loaded,
            len(self.vector_store.chunks),
            self.gemini_configured,
        )

    @property
    def gemini_configured(self) -> bool:
        key = settings.gemini_api_key
        return bool(key and key != "your_gemini_api_key_here" and genai is not None)

    def _get_gemini_client(self):
        if not self.gemini_configured:
            raise RuntimeError(
                "GEMINI_API_KEY is not configured. Add your key to backend/.env and restart the server."
            )
        if self._gemini_client is None:
            self._gemini_client = genai.Client(api_key=settings.gemini_api_key)
        return self._gemini_client

    def reindex(self) -> dict[str, Any]:
        """Reprocess all PDFs in backend/data and hot-reload both FAISS and BM25 indexes."""
        result = run_ingestion(
            data_dir=settings.data_dir,
            embedding_service=self.embedding_service,
            vector_store=self.vector_store,
        )
        if result["status"] == "success":
            self.retriever.build_bm25_index()
        return result

    def _is_not_available_answer(self, answer: str) -> bool:
        norm = answer.strip().strip('"\'*_`').strip().lower().rstrip(".")
        target = NOT_AVAILABLE_MESSAGE.strip().lower().rstrip(".")
        return norm == target or norm.startswith(target)

    def answer(
        self,
        question: str,
        history: list[dict[str, str]] | None = None,
        document_filter: str | None = None,
        top_k: int | None = None,
    ) -> AskResponse:
        """Execute full retrieve -> relevance check -> Gemini generate -> cite workflow."""
        if not self.vector_store.is_loaded:
            raise RuntimeError(
                "No academic documents are indexed yet. Upload KLH_Document.pdf to backend/data/ "
                "and call POST /api/reindex (or run `python ingest.py`)."
            )

        k = top_k or settings.retrieval_top_k
        t0 = time.perf_counter()
        retrieved = self.retriever.retrieve(question, top_k=k, document_filter=document_filter)
        retrieval_ms = round((time.perf_counter() - t0) * 1000, 1)

        strength, evidence_note, below_threshold = assess_evidence_strength(
            retrieved,
            min_relevance_score=settings.min_relevance_score,
        )

        # Out-of-scope / zero-evidence gate: skip LLM hallucination risk entirely
        if below_threshold:
            return AskResponse(
                answer=NOT_AVAILABLE_MESSAGE,
                sources=[],
                evidence_strength="none",
                evidence_note=evidence_note,
                follow_up_questions=[],
                out_of_scope=True,
                model_used="retrieval-gate",
                retrieval_time_ms=retrieval_ms,
                generation_time_ms=0.0,
            )

        citations = _build_citations(retrieved)
        prompt = build_rag_prompt(
            question=question,
            chunks=[r.chunk for r in retrieved],
            history=history,
            include_follow_ups=True,
        )

        client = self._get_gemini_client()
        t1 = time.perf_counter()
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                temperature=0.1,
                top_p=0.9,
            ),
        )
        generation_ms = round((time.perf_counter() - t1) * 1000, 1)

        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            raise RuntimeError("Gemini returned an empty response.")

        clean_answer, follow_ups = _extract_follow_ups(raw_text)
        out_of_scope = self._is_not_available_answer(clean_answer)

        return AskResponse(
            answer=clean_answer,
            sources=[] if out_of_scope else citations,
            evidence_strength="none" if out_of_scope else strength,
            evidence_note=(
                "The retrieved passages did not contain sufficient evidence to answer this question."
                if out_of_scope
                else evidence_note
            ),
            follow_up_questions=[] if out_of_scope else follow_ups,
            out_of_scope=out_of_scope,
            model_used=settings.gemini_model,
            retrieval_time_ms=retrieval_ms,
            generation_time_ms=generation_ms,
        )

    def stream_answer(
        self,
        question: str,
        history: list[dict[str, str]] | None = None,
        document_filter: str | None = None,
        top_k: int | None = None,
    ) -> Generator[str, None, None]:
        """Yield Server-Sent Events (SSE) JSON lines for smooth streaming UX."""

        def sse(payload: dict[str, Any]) -> str:
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

        if not self.vector_store.is_loaded:
            yield sse(
                {
                    "type": "error",
                    "message": "No academic documents are indexed yet. Upload KLH_Document.pdf to backend/data/ and reindex.",
                }
            )
            return

        try:
            k = top_k or settings.retrieval_top_k
            t0 = time.perf_counter()
            retrieved = self.retriever.retrieve(question, top_k=k, document_filter=document_filter)
            retrieval_ms = round((time.perf_counter() - t0) * 1000, 1)

            strength, evidence_note, below_threshold = assess_evidence_strength(
                retrieved,
                min_relevance_score=settings.min_relevance_score,
            )

            if below_threshold:
                yield sse(
                    {
                        "type": "done",
                        "answer": NOT_AVAILABLE_MESSAGE,
                        "sources": [],
                        "evidence_strength": "none",
                        "evidence_note": evidence_note,
                        "follow_up_questions": [],
                        "out_of_scope": True,
                        "model_used": "retrieval-gate",
                        "retrieval_time_ms": retrieval_ms,
                        "generation_time_ms": 0.0,
                    }
                )
                return

            client = self._get_gemini_client()
            citations = _build_citations(retrieved)
            yield sse(
                {
                    "type": "metadata",
                    "sources": [c.model_dump() for c in citations],
                    "evidence_strength": strength,
                    "evidence_note": evidence_note,
                    "retrieval_time_ms": retrieval_ms,
                }
            )

            prompt = build_rag_prompt(
                question=question,
                chunks=[r.chunk for r in retrieved],
                history=history,
                include_follow_ups=True,
            )

            t1 = time.perf_counter()
            collected = ""
            sent_len = 0

            stream = client.models.generate_content_stream(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_INSTRUCTION,
                    temperature=0.1,
                    top_p=0.9,
                ),
            )
            for part in stream:
                chunk_text = getattr(part, "text", None) or ""
                if not chunk_text:
                    continue
                collected += chunk_text
                # Hold back full or partial trailing FOLLOW_UPS: marker from live stream
                safe_end = _safe_stream_end(collected)
                if safe_end > sent_len:
                    delta = collected[sent_len:safe_end]
                    sent_len = safe_end
                    yield sse({"type": "delta", "text": delta})

            generation_ms = round((time.perf_counter() - t1) * 1000, 1)
            clean_answer, follow_ups = _extract_follow_ups(collected)
            out_of_scope = self._is_not_available_answer(clean_answer)

            yield sse(
                {
                    "type": "done",
                    "answer": clean_answer,
                    "sources": [] if out_of_scope else [c.model_dump() for c in citations],
                    "evidence_strength": "none" if out_of_scope else strength,
                    "evidence_note": (
                        "The retrieved passages did not contain sufficient evidence to answer this question."
                        if out_of_scope
                        else evidence_note
                    ),
                    "follow_up_questions": [] if out_of_scope else follow_ups,
                    "out_of_scope": out_of_scope,
                    "model_used": settings.gemini_model,
                    "retrieval_time_ms": retrieval_ms,
                    "generation_time_ms": generation_ms,
                }
            )
        except Exception as exc:
            logger.exception("Error during streaming generation: %s", exc)
            yield sse({"type": "error", "message": str(exc)})
