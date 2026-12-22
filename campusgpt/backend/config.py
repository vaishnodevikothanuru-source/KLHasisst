"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")


def _resolve_dir(env_key: str, default_name: str) -> Path:
    raw = os.getenv(env_key, default_name).strip()
    path = Path(raw)
    if not path.is_absolute():
        path = BACKEND_DIR / path
    return path


def _parse_origins(raw: str) -> list[str]:
    items = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return items or ["http://localhost:5173", "http://127.0.0.1:5173"]


@dataclass(frozen=True)
class Settings:
    """Centralized runtime settings for the CAMPUSGPT backend."""

    app_name: str = "CAMPUSGPT API"
    app_version: str = "1.0.0"

    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    gemini_model: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip())

    embedding_model: str = field(default_factory=lambda: os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2").strip())

    chunk_target_tokens: int = field(default_factory=lambda: int(os.getenv("CHUNK_TARGET_TOKENS", "480")))
    chunk_max_tokens: int = field(default_factory=lambda: int(os.getenv("CHUNK_MAX_TOKENS", "600")))
    chunk_overlap_tokens: int = field(default_factory=lambda: int(os.getenv("CHUNK_OVERLAP_TOKENS", "65")))

    retrieval_top_k: int = field(default_factory=lambda: int(os.getenv("RETRIEVAL_TOP_K", "5")))
    semantic_candidates: int = field(default_factory=lambda: int(os.getenv("SEMANTIC_CANDIDATES", "15")))
    bm25_candidates: int = field(default_factory=lambda: int(os.getenv("BM25_CANDIDATES", "15")))
    rrf_k: int = field(default_factory=lambda: int(os.getenv("RRF_K", "60")))
    min_relevance_score: float = field(default_factory=lambda: float(os.getenv("MIN_RELEVANCE_SCORE", "0.22")))

    admin_api_key: str = field(default_factory=lambda: os.getenv("ADMIN_API_KEY", "").strip())
    cors_origins: list[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
        )
    )

    data_dir: Path = field(default_factory=lambda: _resolve_dir("DATA_DIR", "data"))
    storage_dir: Path = field(default_factory=lambda: _resolve_dir("STORAGE_DIR", "storage"))
    primary_document: str = field(default_factory=lambda: os.getenv("PRIMARY_DOCUMENT", "KLH_Document.pdf").strip())

    @property
    def faiss_index_path(self) -> Path:
        return self.storage_dir / "faiss.index"

    @property
    def metadata_path(self) -> Path:
        return self.storage_dir / "chunks_metadata.json"

    @property
    def manifest_path(self) -> Path:
        return self.storage_dir / "ingestion_manifest.json"


settings = Settings()
