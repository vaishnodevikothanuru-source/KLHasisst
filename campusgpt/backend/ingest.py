"""PDF ingestion CLI and reusable function: extract -> chunk -> embed -> persist FAISS."""

from __future__ import annotations

import json
import logging
import sys
import time
from pathlib import Path
from typing import Any

from chunking import chunk_pages
from config import settings
from embeddings import EmbeddingService
from pdf_processor import extract_pdf
from vector_store import FAISSVectorStore

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger(__name__)


def discover_pdfs(data_dir: Path) -> list[Path]:
    """List all PDF files inside the configured data directory."""
    if not data_dir.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        return []
    return sorted(p for p in data_dir.iterdir() if p.is_file() and p.suffix.lower() == ".pdf")


def run_ingestion(
    data_dir: Path | None = None,
    embedding_service: EmbeddingService | None = None,
    vector_store: FAISSVectorStore | None = None,
) -> dict[str, Any]:
    """Process all PDFs in data_dir, build FAISS index, and persist metadata + manifest."""
    start = time.perf_counter()
    target_dir = data_dir or settings.data_dir
    pdfs = discover_pdfs(target_dir)

    if not pdfs:
        logger.warning("No PDF files found in %s", target_dir)
        return {
            "status": "no_documents",
            "documents_processed": [],
            "total_pages": 0,
            "total_tables": 0,
            "total_chunks": 0,
            "duration_seconds": round(time.perf_counter() - start, 2),
            "message": f"No PDF files found in {target_dir}. Upload KLH_Document.pdf and re-run ingestion.",
        }

    all_chunks: list[dict[str, Any]] = []
    doc_stats: list[dict[str, Any]] = []
    total_pages = 0
    total_tables = 0

    for pdf_path in pdfs:
        pages = extract_pdf(pdf_path)
        page_count = len(pages)
        table_count = sum(len(p.tables) for p in pages)
        chunks = chunk_pages(
            pages,
            target_tokens=settings.chunk_target_tokens,
            max_tokens=settings.chunk_max_tokens,
            overlap_tokens=settings.chunk_overlap_tokens,
        )
        all_chunks.extend(chunk.to_dict() for chunk in chunks)
        total_pages += page_count
        total_tables += table_count
        doc_stats.append(
            {
                "filename": pdf_path.name,
                "size_bytes": pdf_path.stat().st_size,
                "page_count": page_count,
                "table_count": table_count,
                "chunk_count": len(chunks),
            }
        )
        logger.info(
            "Processed %s: %d pages, %d tables, %d chunks",
            pdf_path.name,
            page_count,
            table_count,
            len(chunks),
        )

    if not all_chunks:
        return {
            "status": "no_documents",
            "documents_processed": [p.name for p in pdfs],
            "total_pages": total_pages,
            "total_tables": total_tables,
            "total_chunks": 0,
            "duration_seconds": round(time.perf_counter() - start, 2),
            "message": "PDFs were found, but no extractable text or tables could be parsed.",
        }

    embedder = embedding_service or EmbeddingService(settings.embedding_model)
    logger.info("Generating embeddings for %d chunks using %s...", len(all_chunks), embedder.model_name)
    embeddings = embedder.embed_documents([c["text"] for c in all_chunks])

    store = vector_store or FAISSVectorStore(settings.faiss_index_path, settings.metadata_path)
    store.build(embeddings, all_chunks)
    store.save()

    manifest = {
        "embedding_model": embedder.model_name,
        "chunk_target_tokens": settings.chunk_target_tokens,
        "chunk_max_tokens": settings.chunk_max_tokens,
        "chunk_overlap_tokens": settings.chunk_overlap_tokens,
        "total_pages": total_pages,
        "total_tables": total_tables,
        "total_chunks": len(all_chunks),
        "documents": doc_stats,
        "indexed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    settings.manifest_path.parent.mkdir(parents=True, exist_ok=True)
    with settings.manifest_path.open("w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent=2)

    elapsed = round(time.perf_counter() - start, 2)
    return {
        "status": "success",
        "documents_processed": [d["filename"] for d in doc_stats],
        "total_pages": total_pages,
        "total_tables": total_tables,
        "total_chunks": len(all_chunks),
        "duration_seconds": elapsed,
        "message": f"Successfully indexed {len(doc_stats)} document(s) ({total_pages} pages, {total_tables} tables, {len(all_chunks)} chunks) in {elapsed}s.",
    }


if __name__ == "__main__":
    result = run_ingestion()
    print(json.dumps(result, indent=2))
    if result["status"] != "success":
        sys.exit(1)
