"""Page-wise PDF extraction using PyMuPDF (fitz) and table extraction using pdfplumber."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from pathlib import Path

try:
    import pymupdf as fitz  # PyMuPDF >= 1.24 (avoids fitz FutureWarning on 2.x)
except ImportError:  # pragma: no cover
    import fitz  # PyMuPDF

logger = logging.getLogger(__name__)

try:
    import pdfplumber
except ImportError:  # pragma: no cover - surfaced clearly at runtime
    pdfplumber = None  # type: ignore[assignment]


@dataclass
class ExtractedTable:
    """Structured table extracted from a single PDF page."""

    page: int
    section: str
    markdown: str
    row_count: int


@dataclass
class ExtractedPage:
    """Extracted text, detected headings, and tables for one PDF page."""

    document: str
    page: int  # 1-indexed original PDF page number
    text: str
    headings: list[str] = field(default_factory=list)
    active_section: str = "General"
    tables: list[ExtractedTable] = field(default_factory=list)


_NUMBERED_HEADING_RE = re.compile(
    r"^(?:\d+(?:\.\d+){0,3}[\.\)]?\s+|(?:SECTION|CHAPTER|ARTICLE|PART|RULE|CLAUSE|ANNEXURE|APPENDIX)\s+[A-Z0-9\.\-]+[:\.\s]+)"
    r"[A-Za-z][^\n]{2,95}$",
    re.IGNORECASE,
)


def _clean_text(raw: str) -> str:
    """Normalize PDF extraction whitespace while preserving paragraph and line breaks."""
    text = raw.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    # Repair soft hyphen line-breaks (e.g. "regu-\nlations" -> "regulations")
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    # Collapse excessive spaces inside lines
    lines = [re.sub(r"[ \t]{2,}", " ", line).strip() for line in text.split("\n")]
    # Drop isolated page numbers or single-character noise lines
    cleaned_lines: list[str] = []
    for line in lines:
        if re.fullmatch(r"(?:page\s*)?\d+\s*(?:of\s*\d+)?", line, re.IGNORECASE):
            continue
        cleaned_lines.append(line)
    # Collapse 3+ consecutive blank lines into 2
    joined = "\n".join(cleaned_lines)
    joined = re.sub(r"\n{3,}", "\n\n", joined)
    return joined.strip()


def _looks_like_heading(line: str, is_bold: bool, font_size: float, median_size: float) -> bool:
    """Heuristic to detect regulatory section headings using typography and numbering."""
    stripped = line.strip()
    if len(stripped) < 4 or len(stripped) > 120:
        return False
    # Ignore pure numbers, punctuation, or table-like rows
    if re.fullmatch(r"[\d\s\.\-\|/%]+", stripped):
        return False
    if stripped.endswith((".", ";", ",")) and not _NUMBERED_HEADING_RE.match(stripped):
        return False
    alpha_chars = sum(c.isalpha() for c in stripped)
    if alpha_chars < 3:
        return False

    larger_font = font_size >= median_size * 1.12
    slightly_larger_bold = is_bold and font_size >= median_size * 0.98
    all_caps_short = stripped.isupper() and 2 <= len(stripped.split()) <= 12

    if _NUMBERED_HEADING_RE.match(stripped) and (is_bold or larger_font or len(stripped) <= 90):
        return True
    if larger_font and len(stripped.split()) <= 14:
        return True
    if slightly_larger_bold and len(stripped.split()) <= 12 and not stripped.endswith(":"):
        return True
    if all_caps_short:
        return True
    return False


def _extract_headings_from_page(page: fitz.Page) -> list[str]:
    """Use PyMuPDF font spans to identify section headings on a page."""
    headings: list[str] = []
    try:
        page_dict = page.get_text("dict")
    except Exception as exc:  # pragma: no cover
        logger.debug("Failed to read text dict on page %s: %s", page.number + 1, exc)
        return headings

    sizes: list[float] = []
    blocks = page_dict.get("blocks", [])
    for block in blocks:
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                txt = span.get("text", "").strip()
                if txt and span.get("size", 0) > 0:
                    sizes.append(float(span["size"]))

    if not sizes:
        return headings

    sizes.sort()
    median_size = sizes[len(sizes) // 2]

    seen: set[str] = set()
    for block in blocks:
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            line_text = "".join(span.get("text", "") for span in spans).strip()
            line_text = re.sub(r"\s+", " ", line_text)
            if not line_text:
                continue
            max_size = max((float(s.get("size", 0)) for s in spans), default=median_size)
            is_bold = any(
                (int(s.get("flags", 0)) & 16) != 0 or "bold" in str(s.get("font", "")).lower()
                for s in spans
                if s.get("text", "").strip()
            )
            if _looks_like_heading(line_text, is_bold, max_size, median_size):
                norm = line_text.lower()
                if norm not in seen:
                    seen.add(norm)
                    headings.append(line_text)

    return headings


def _table_to_markdown(rows: list[list[str | None]]) -> tuple[str, int]:
    """Convert extracted pdfplumber table rows into clean Markdown."""
    cleaned_rows: list[list[str]] = []
    for row in rows:
        if not row:
            continue
        cells = [re.sub(r"\s+", " ", (cell or "").replace("\n", " ")).strip() for cell in row]
        if any(cells):
            cleaned_rows.append(cells)

    if len(cleaned_rows) < 2:
        return "", 0

    col_count = max(len(r) for r in cleaned_rows)
    if col_count < 2:
        return "", 0

    padded = [r + [""] * (col_count - len(r)) for r in cleaned_rows]
    # Escape pipes inside cells
    escaped = [[cell.replace("|", "\\|") for cell in r] for r in padded]

    header = "| " + " | ".join(escaped[0]) + " |"
    separator = "| " + " | ".join(["---"] * col_count) + " |"
    body = ["| " + " | ".join(r) + " |" for r in escaped[1:]]
    return "\n".join([header, separator, *body]), len(escaped)


def _extract_tables_for_document(pdf_path: Path) -> dict[int, list[tuple[str, int]]]:
    """Extract tables page-by-page using pdfplumber, returning {1_indexed_page: [(md, rows)]}."""
    tables_by_page: dict[int, list[tuple[str, int]]] = {}
    if pdfplumber is None:
        logger.warning("pdfplumber is not installed; skipping structured table extraction for %s", pdf_path.name)
        return tables_by_page

    try:
        with pdfplumber.open(pdf_path) as pdf:
            for idx, page in enumerate(pdf.pages, start=1):
                try:
                    raw_tables = page.extract_tables() or []
                except Exception as exc:
                    logger.warning("pdfplumber table extraction error on %s page %d: %s", pdf_path.name, idx, exc)
                    continue
                md_tables: list[tuple[str, int]] = []
                for raw_table in raw_tables:
                    md, row_count = _table_to_markdown(raw_table)
                    if md and row_count >= 2:
                        md_tables.append((md, row_count))
                if md_tables:
                    tables_by_page[idx] = md_tables
    except Exception as exc:
        logger.warning("pdfplumber failed to open %s: %s", pdf_path.name, exc)

    return tables_by_page


def extract_pdf(pdf_path: Path) -> list[ExtractedPage]:
    """Extract text, section headings, and tables from every page of a PDF."""
    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    doc_name = pdf_path.name
    tables_by_page = _extract_tables_for_document(pdf_path)
    extracted_pages: list[ExtractedPage] = []
    current_section = "General Overview"

    try:
        with fitz.open(pdf_path) as doc:
            total_pages = len(doc)
            logger.info("Extracting %d pages from %s", total_pages, doc_name)

            for page_index in range(total_pages):
                page_num = page_index + 1
                try:
                    page = doc[page_index]
                    raw_text = page.get_text("text") or ""
                    cleaned_text = _clean_text(raw_text)
                    headings = _extract_headings_from_page(page)
                except Exception as exc:
                    logger.error("PyMuPDF failed on %s page %d: %s", doc_name, page_num, exc)
                    continue

                if headings:
                    # Prefer the most specific heading on the page as the active section
                    # while keeping prior context across pages with no new heading.
                    current_section = headings[0]

                page_tables: list[ExtractedTable] = []
                for md, row_count in tables_by_page.get(page_num, []):
                    page_tables.append(
                        ExtractedTable(
                            page=page_num,
                            section=current_section,
                            markdown=md,
                            row_count=row_count,
                        )
                    )

                extracted_pages.append(
                    ExtractedPage(
                        document=doc_name,
                        page=page_num,
                        text=cleaned_text,
                        headings=headings,
                        active_section=current_section,
                        tables=page_tables,
                    )
                )
    except Exception as exc:
        raise RuntimeError(f"Failed to process PDF '{doc_name}': {exc}") from exc

    return extracted_pages
