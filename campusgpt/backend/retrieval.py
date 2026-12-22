"""Hybrid retrieval combining FAISS semantic search and BM25 keyword search via RRF."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any

from embeddings import EmbeddingService
from vector_store import FAISSVectorStore

logger = logging.getLogger(__name__)

try:
    from rank_bm25 import BM25Okapi
except ImportError:  # pragma: no cover
    BM25Okapi = None  # type: ignore[assignment]

_STOPWORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
    "in", "on", "at", "to", "for", "of", "with", "by", "from", "as", "into",
    "what", "which", "who", "whom", "whose", "where", "when", "why", "how",
    "do", "does", "did", "can", "could", "should", "would", "will", "shall",
    "may", "might", "i", "my", "me", "we", "our", "you", "your", "it", "its",
    "this", "that", "these", "those", "and", "or", "but", "if", "then", "than",
    "about", "tell", "explain", "please", "give",
}

# Lightweight academic synonym map strictly for query expansion (never answers).
# Helps BM25 match student phrasing ("cheat", "copying") to formal terms ("malpractice").
_QUERY_EXPANSIONS: dict[str, list[str]] = {
    "cheat": ["malpractice", "unfair", "means", "copying", "plagiarism"],
    "cheating": ["malpractice", "unfair", "means", "copying", "disciplinary"],
    "copy": ["malpractice", "copying", "unfair", "means"],
    "copying": ["malpractice", "unfair", "means", "disciplinary", "penalty"],
    "exam": ["examination", "semester", "end", "in"],
    "exams": ["examination", "examinations", "semester"],
    "marks": ["distribution", "weightage", "evaluation", "assessment", "scoring"],
    "grades": ["grading", "cgpa", "sgpa", "letter", "grade"],
    "grade": ["grading", "cgpa", "sgpa", "letter"],
    "fail": ["detained", "backlog", "supplementary", "arrear", "condonation"],
    "medical": ["condonation", "health", "exemption", "shortage", "illness"],
    "sick": ["medical", "condonation", "health", "attendance"],
    "attendance": ["condonation", "detention", "shortage", "promotion", "percentage"],
    "switch": ["transfer", "change", "branch"],
    "change": ["transfer", "branch", "migration"],
    "branch": ["transfer", "change", "program", "department"],
    "betterment": ["improvement", "retake", "honors", "honours"],
    "honors": ["honours", "distinction", "degree", "credits"],
    "minor": ["major", "double", "specialization", "credits"],
    "credits": ["credit", "limit", "registration", "minimum", "maximum"],
    "distinction": ["first", "class", "cgpa", "award", "division"],
}


def tokenize_for_bm25(text: str, expand_synonyms: bool = False) -> list[str]:
    """Tokenize text into normalized lowercase keywords for BM25."""
    tokens = re.findall(r"[a-zA-Z0-9]+", text.lower())
    filtered = [t for t in tokens if len(t) > 1 and t not in _STOPWORDS]
    if expand_synonyms:
        extras: list[str] = []
        for token in filtered:
            for syn in _QUERY_EXPANSIONS.get(token, []):
                if syn not in filtered and syn not in extras:
                    extras.append(syn)
        filtered.extend(extras)
    return filtered


@dataclass
class RetrievedChunk:
    """Chunk paired with transparent semantic, keyword, and fused ranking scores."""

    chunk: dict[str, Any]
    semantic_score: float
    bm25_score: float
    rrf_score: float
    semantic_rank: int | None = None
    bm25_rank: int | None = None


class HybridRetriever:
    """Combines FAISS cosine similarity and BM25 keyword retrieval using Reciprocal Rank Fusion."""

    def __init__(
        self,
        vector_store: FAISSVectorStore,
        embedding_service: EmbeddingService,
        rrf_k: int = 60,
        semantic_candidates: int = 15,
        bm25_candidates: int = 15,
    ) -> None:
        self.vector_store = vector_store
        self.embedding_service = embedding_service
        self.rrf_k = rrf_k
        self.semantic_candidates = semantic_candidates
        self.bm25_candidates = bm25_candidates
        self._bm25 = None
        self._tokenized_corpus: list[list[str]] = []

    def build_bm25_index(self) -> None:
        """Build in-memory BM25 index over loaded chunk texts and section headings."""
        if not self.vector_store.chunks:
            self._bm25 = None
            self._tokenized_corpus = []
            return
        if BM25Okapi is None:
            logger.warning("rank-bm25 is not installed; falling back to semantic-only retrieval.")
            self._bm25 = None
            return

        self._tokenized_corpus = [
            tokenize_for_bm25(f"{c.get('section', '')} {c.get('text', '')}", expand_synonyms=False)
            for c in self.vector_store.chunks
        ]
        # Avoid division-by-zero if all documents happen to be empty
        if any(self._tokenized_corpus):
            self._bm25 = BM25Okapi(self._tokenized_corpus)
            logger.info("Built BM25 index over %d chunks", len(self._tokenized_corpus))
        else:
            self._bm25 = None

    def _bm25_search(
        self,
        query: str,
        top_k: int,
        document_filter: str | None = None,
    ) -> list[tuple[int, float]]:
        if self._bm25 is None:
            return []
        query_tokens = tokenize_for_bm25(query, expand_synonyms=True)
        if not query_tokens:
            return []

        scores = self._bm25.get_scores(query_tokens)
        ranked = sorted(enumerate(scores), key=lambda item: item[1], reverse=True)
        results: list[tuple[int, float]] = []
        for idx, score in ranked:
            if score <= 0:
                break
            if document_filter and self.vector_store.chunks[idx].get("document") != document_filter:
                continue
            results.append((idx, float(score)))
            if len(results) >= top_k:
                break
        return results

    def retrieve(
        self,
        query: str,
        top_k: int = 5,
        document_filter: str | None = None,
    ) -> list[RetrievedChunk]:
        """Run FAISS + BM25 and fuse ranks with Reciprocal Rank Fusion: sum(1 / (k + rank))."""
        if not self.vector_store.is_loaded:
            return []

        # 1. Semantic retrieval (FAISS cosine similarity)
        query_vec = self.embedding_service.embed_query(query)
        sem_hits = self.vector_store.search(
            query_vec,
            top_k=max(self.semantic_candidates, top_k * 2),
            document_filter=document_filter,
        )

        # 2. Keyword retrieval (BM25 with query synonym expansion)
        bm25_hits = self._bm25_search(
            query,
            top_k=max(self.bm25_candidates, top_k * 2),
            document_filter=document_filter,
        )

        # 3. Reciprocal Rank Fusion
        merged: dict[int, dict[str, Any]] = {}
        for rank, (idx, score) in enumerate(sem_hits, start=1):
            entry = merged.setdefault(
                idx,
                {"sem": 0.0, "bm25": 0.0, "rrf": 0.0, "sem_rank": None, "bm25_rank": None},
            )
            entry["sem"] = score
            entry["sem_rank"] = rank
            entry["rrf"] += 1.0 / (self.rrf_k + rank)

        for rank, (idx, score) in enumerate(bm25_hits, start=1):
            entry = merged.setdefault(
                idx,
                {"sem": 0.0, "bm25": 0.0, "rrf": 0.0, "sem_rank": None, "bm25_rank": None},
            )
            entry["bm25"] = score
            entry["bm25_rank"] = rank
            # Slightly smaller weight if BM25 is matching only loosely? Equal RRF is standard & transparent.
            entry["rrf"] += 1.0 / (self.rrf_k + rank)

        ranked_indices = sorted(
            merged.items(),
            key=lambda kv: (kv[1]["rrf"], kv[1]["sem"]),
            reverse=True,
        )[:top_k]

        results: list[RetrievedChunk] = []
        for idx, stats in ranked_indices:
            results.append(
                RetrievedChunk(
                    chunk=self.vector_store.chunks[idx],
                    semantic_score=round(stats["sem"], 4),
                    bm25_score=round(stats["bm25"], 4),
                    rrf_score=round(stats["rrf"], 5),
                    semantic_rank=stats["sem_rank"],
                    bm25_rank=stats["bm25_rank"],
                )
            )
        return results


def assess_evidence_strength(
    results: list[RetrievedChunk],
    min_relevance_score: float = 0.22,
) -> tuple[str, str, bool]:
    """Compute a transparent retrieval-quality indicator (NOT a probability score).

    Returns (strength, note, is_below_threshold).
    """
    if not results:
        return (
            "none",
            "No matching passages were retrieved from the indexed academic documents.",
            True,
        )

    top_sem = max(r.semantic_score for r in results)
    top_bm25 = max(r.bm25_score for r in results)
    both_matched = any(r.semantic_rank is not None and r.bm25_rank is not None for r in results[:3])

    if top_sem < min_relevance_score and top_bm25 < 1.5:
        return (
            "none",
            f"Top semantic similarity ({top_sem:.2f}) and keyword match ({top_bm25:.2f}) are below the minimum relevance threshold ({min_relevance_score:.2f}).",
            True,
        )

    if top_sem >= 0.50 and (both_matched or top_bm25 >= 3.0):
        return (
            "high",
            f"Strong retrieval agreement: top semantic similarity {top_sem:.2f} with keyword confirmation (BM25 {top_bm25:.2f}).",
            False,
        )
    if top_sem >= 0.36 or (both_matched and top_sem >= min_relevance_score):
        return (
            "moderate",
            f"Moderate retrieval match: top semantic similarity {top_sem:.2f} (BM25 {top_bm25:.2f}). Verify against the cited PDF page.",
            False,
        )
    return (
        "low",
        f"Weak retrieval match: top semantic similarity {top_sem:.2f} (BM25 {top_bm25:.2f}). The exact regulation may not be covered.",
        False,
    )
