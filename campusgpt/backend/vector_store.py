"""FAISS CPU vector store with disk persistence and metadata storage."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

try:
    import faiss
except ImportError:  # pragma: no cover
    faiss = None  # type: ignore[assignment]


class FAISSVectorStore:
    """Manages a FAISS IndexFlatIP (cosine similarity for normalized vectors) on disk."""

    def __init__(self, index_path: Path, metadata_path: Path) -> None:
        self.index_path = index_path
        self.metadata_path = metadata_path
        self.index = None
        self.chunks: list[dict[str, Any]] = []

    @property
    def is_loaded(self) -> bool:
        return self.index is not None and len(self.chunks) > 0

    def build(self, embeddings: np.ndarray, chunks: list[dict[str, Any]]) -> None:
        """Create a fresh FAISS inner-product index from normalized embeddings."""
        if faiss is None:
            raise RuntimeError(
                "faiss-cpu is not installed. Run `pip install faiss-cpu` in your backend environment."
            )
        if embeddings.size == 0 or not chunks:
            raise ValueError("Cannot build FAISS index with empty embeddings or chunks.")
        if embeddings.shape[0] != len(chunks):
            raise ValueError(
                f"Embedding count ({embeddings.shape[0]}) does not match chunk count ({len(chunks)})."
            )

        vectors = np.ascontiguousarray(embeddings, dtype=np.float32)
        faiss.normalize_L2(vectors)
        dim = vectors.shape[1]

        index = faiss.IndexFlatIP(dim)
        index.add(vectors)
        self.index = index
        self.chunks = chunks
        logger.info("Built FAISS IndexFlatIP with %d vectors (dim=%d)", index.ntotal, dim)

    def save(self) -> None:
        """Persist FAISS index and chunk metadata JSON to disk."""
        if not self.is_loaded or self.index is None:
            raise RuntimeError("Cannot save an empty vector store.")
        self.index_path.parent.mkdir(parents=True, exist_ok=True)
        self.metadata_path.parent.mkdir(parents=True, exist_ok=True)

        faiss.write_index(self.index, str(self.index_path))
        with self.metadata_path.open("w", encoding="utf-8") as handle:
            json.dump(self.chunks, handle, ensure_ascii=False, indent=2)

        logger.info("Saved FAISS index to %s and metadata to %s", self.index_path, self.metadata_path)

    def load(self) -> bool:
        """Load persisted FAISS index and metadata if present. Returns True on success."""
        if faiss is None:
            logger.warning("faiss-cpu is not installed; vector index cannot be loaded.")
            return False
        if not self.index_path.exists() or not self.metadata_path.exists():
            logger.info("No persisted index found at %s", self.index_path)
            return False
        try:
            self.index = faiss.read_index(str(self.index_path))
            with self.metadata_path.open("r", encoding="utf-8") as handle:
                self.chunks = json.load(handle)
            if self.index.ntotal != len(self.chunks):
                logger.warning(
                    "Index size (%d) != metadata count (%d); reindexing recommended.",
                    self.index.ntotal,
                    len(self.chunks),
                )
            logger.info("Loaded FAISS index (%d vectors) from %s", self.index.ntotal, self.index_path)
            return True
        except Exception as exc:
            logger.error("Failed to load persisted FAISS index: %s", exc)
            self.index = None
            self.chunks = []
            return False

    def search(
        self,
        query_vector: np.ndarray,
        top_k: int = 15,
        document_filter: str | None = None,
    ) -> list[tuple[int, float]]:
        """Return [(chunk_index, cosine_similarity)] ranked descending."""
        if not self.is_loaded or self.index is None:
            return []

        q = np.ascontiguousarray(query_vector, dtype=np.float32)
        if q.ndim == 1:
            q = q.reshape(1, -1)
        faiss.normalize_L2(q)

        # Search all chunks when filtering by document so smaller PDFs are never dropped
        search_k = len(self.chunks) if document_filter else min(len(self.chunks), top_k)
        scores, indices = self.index.search(q, search_k)

        results: list[tuple[int, float]] = []
        for idx, score in zip(indices[0].tolist(), scores[0].tolist()):
            if idx < 0 or idx >= len(self.chunks):
                continue
            if document_filter and self.chunks[idx].get("document") != document_filter:
                continue
            results.append((idx, float(score)))
            if len(results) >= top_k:
                break
        return results
