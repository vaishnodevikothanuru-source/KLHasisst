"""Semantic-aware document chunking preserving section titles, tables, and page numbers."""

from __future__ import annotations

import hashlib
import re
from dataclasses import asdict, dataclass

from pdf_processor import ExtractedPage


@dataclass
class DocumentChunk:
    """Single indexed unit stored in chunks_metadata.json."""

    chunk_id: str
    text: str
    page: int
    section: str
    document: str
    chunk_type: str = "text"  # "text" | "table" | "mixed"
    token_estimate: int = 0

    def to_dict(self) -> dict:
        return asdict(self)


def estimate_tokens(text: str) -> int:
    """Fast token estimate (~1.3 tokens per whitespace-delimited word for English regulatory text)."""
    words = len(text.split())
    return max(1, int(round(words * 1.3))) if words else 0


def _split_into_paragraphs(text: str) -> list[str]:
    """Split page text into logical paragraphs / regulatory clauses."""
    raw_blocks = re.split(r"\n{2,}", text.strip())
    paragraphs: list[str] = []
    for block in raw_blocks:
        cleaned = block.strip()
        if not cleaned:
            continue
        # Further split long blocks at numbered sub-clauses (e.g. "\n1. ", "\n(a) ", "\n• ")
        sub_parts = re.split(
            r"\n(?=(?:\d+(?:\.\d+)*[\.\)]\s+|\([a-z0-9]+\)\s+|[-•▪]\s+))",
            cleaned,
        )
        for part in sub_parts:
            p = part.strip()
            if p:
                paragraphs.append(p)
    return paragraphs


def _split_oversized_paragraph(paragraph: str, max_tokens: int) -> list[str]:
    """Split a paragraph larger than max_tokens along sentence boundaries."""
    if estimate_tokens(paragraph) <= max_tokens:
        return [paragraph]

    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\(])", paragraph)
    if len(sentences) == 1:
        # Fallback: word-based split to guarantee chunk ceiling
        words = paragraph.split()
        max_words = max(80, int(max_tokens / 1.3))
        return [
            " ".join(words[i : i + max_words])
            for i in range(0, len(words), max_words)
        ]

    parts: list[str] = []
    current: list[str] = []
    current_tokens = 0
    for sentence in sentences:
        s_tokens = estimate_tokens(sentence)
        if current and current_tokens + s_tokens > max_tokens:
            parts.append(" ".join(current).strip())
            current = [sentence]
            current_tokens = s_tokens
        else:
            current.append(sentence)
            current_tokens += s_tokens
    if current:
        parts.append(" ".join(current).strip())
    return parts


def _detect_inline_section(paragraph: str, headings: list[str], fallback: str) -> str:
    """Update active section if a paragraph starts with one of the page's detected headings."""
    first_line = paragraph.splitlines()[0].strip()
    norm_first = re.sub(r"\s+", " ", first_line).lower()
    for heading in headings:
        norm_heading = re.sub(r"\s+", " ", heading).lower()
        if norm_first == norm_heading or norm_first.startswith(norm_heading):
            return heading
    return fallback


def _build_overlap_tail(blocks: list[str], overlap_tokens: int) -> list[str]:
    """Keep the trailing sentences/paragraphs up to overlap_tokens for context continuity."""
    if overlap_tokens <= 0 or not blocks:
        return []
    combined = "\n".join(blocks).strip()
    sentences = re.split(r"(?<=[.!?])\s+", combined)
    selected: list[str] = []
    acc_tokens = 0
    for sent in reversed(sentences):
        t = estimate_tokens(sent)
        if selected and acc_tokens + t > overlap_tokens:
            break
        selected.insert(0, sent)
        acc_tokens += t
    return selected


def _make_chunk_id(document: str, page: int, index: int, text: str) -> str:
    digest = hashlib.sha1(f"{document}:{page}:{index}:{text[:120]}".encode("utf-8")).hexdigest()[:8]
    safe_doc = re.sub(r"[^a-zA-Z0-9]+", "_", document).strip("_").lower()
    return f"{safe_doc}_p{page}_c{index}_{digest}"


def chunk_pages(
    pages: list[ExtractedPage],
    target_tokens: int = 480,
    max_tokens: int = 600,
    overlap_tokens: int = 65,
) -> list[DocumentChunk]:
    """Create semantic-aware chunks keeping tables intact and metadata exact."""
    chunks: list[DocumentChunk] = []
    global_counter = 0

    for page in pages:
        active_section = page.active_section or "General Overview"

        # 1. Chunk body text paragraph-by-paragraph within page boundaries
        #    so every chunk preserves an exact original page number.
        paragraphs = _split_into_paragraphs(page.text)
        expanded: list[tuple[str, str]] = []
        for para in paragraphs:
            active_section = _detect_inline_section(para, page.headings, active_section)
            for piece in _split_oversized_paragraph(para, max_tokens):
                expanded.append((piece, active_section))

        buffer: list[str] = []
        buffer_section = page.active_section or "General Overview"
        buffer_tokens = 0

        def flush_buffer() -> None:
            nonlocal global_counter, buffer, buffer_tokens
            if not buffer:
                return
            text = "\n\n".join(buffer).strip()
            # Filter tiny orphan noise blocks (< 12 tokens) unless it's the only text
            tok = estimate_tokens(text)
            if tok < 12 and chunks:
                buffer = []
                buffer_tokens = 0
                return
            # Prefix section heading when absent so embeddings & BM25 capture section context
            if buffer_section and buffer_section.lower() not in text.lower():
                indexed_text = f"[{buffer_section}]\n{text}"
            else:
                indexed_text = text
            global_counter += 1
            chunks.append(
                DocumentChunk(
                    chunk_id=_make_chunk_id(page.document, page.page, global_counter, indexed_text),
                    text=indexed_text,
                    page=page.page,
                    section=buffer_section,
                    document=page.document,
                    chunk_type="text",
                    token_estimate=estimate_tokens(indexed_text),
                )
            )
            overlap = _build_overlap_tail(buffer, overlap_tokens)
            buffer = overlap
            buffer_tokens = sum(estimate_tokens(s) for s in buffer)

        for piece, sec in expanded:
            piece_tokens = estimate_tokens(piece)
            # Start a fresh chunk on major section change once buffer has meaningful content
            if buffer and sec != buffer_section and buffer_tokens >= 140:
                flush_buffer()
                buffer = []
                buffer_tokens = 0
                buffer_section = sec
            elif not buffer:
                buffer_section = sec

            if buffer and (buffer_tokens + piece_tokens > target_tokens) and buffer_tokens >= 180:
                flush_buffer()
                buffer_section = sec

            buffer.append(piece)
            buffer_tokens += piece_tokens

        # Flush remaining text on the page without carrying overlap across page boundaries
        if buffer:
            text = "\n\n".join(buffer).strip()
            tok = estimate_tokens(text)
            if tok >= 12 or not page.tables:
                if buffer_section and buffer_section.lower() not in text.lower():
                    indexed_text = f"[{buffer_section}]\n{text}"
                else:
                    indexed_text = text
                global_counter += 1
                chunks.append(
                    DocumentChunk(
                        chunk_id=_make_chunk_id(page.document, page.page, global_counter, indexed_text),
                        text=indexed_text,
                        page=page.page,
                        section=buffer_section,
                        document=page.document,
                        chunk_type="text",
                        token_estimate=estimate_tokens(indexed_text),
                    )
                )

        # 2. Keep extracted tables atomic so rows/headers are never severed across chunks
        for table_idx, table in enumerate(page.tables, start=1):
            table_section = table.section or active_section
            header_line = f"[Table {table_idx} — {table_section} (Page {table.page})]\n"
            table_text = header_line + table.markdown
            if estimate_tokens(table_text) <= max_tokens * 2:
                global_counter += 1
                chunks.append(
                    DocumentChunk(
                        chunk_id=_make_chunk_id(page.document, page.page, global_counter, table_text),
                        text=table_text,
                        page=page.page,
                        section=table_section,
                        document=page.document,
                        chunk_type="table",
                        token_estimate=estimate_tokens(table_text),
                    )
                )
            else:
                # Split very large tables by rows while repeating the markdown header row
                lines = table.markdown.splitlines()
                if len(lines) >= 3:
                    tbl_header = "\n".join(lines[:2])
                    body_rows = lines[2:]
                    batch: list[str] = []
                    batch_tokens = estimate_tokens(header_line + tbl_header)
                    for row in body_rows:
                        r_tok = estimate_tokens(row)
                        if batch and batch_tokens + r_tok > max_tokens:
                            part_text = f"{header_line}{tbl_header}\n" + "\n".join(batch)
                            global_counter += 1
                            chunks.append(
                                DocumentChunk(
                                    chunk_id=_make_chunk_id(page.document, page.page, global_counter, part_text),
                                    text=part_text,
                                    page=page.page,
                                    section=table_section,
                                    document=page.document,
                                    chunk_type="table",
                                    token_estimate=estimate_tokens(part_text),
                                )
                            )
                            batch = [row]
                            batch_tokens = estimate_tokens(header_line + tbl_header) + r_tok
                        else:
                            batch.append(row)
                            batch_tokens += r_tok
                    if batch:
                        part_text = f"{header_line}{tbl_header}\n" + "\n".join(batch)
                        global_counter += 1
                        chunks.append(
                            DocumentChunk(
                                chunk_id=_make_chunk_id(page.document, page.page, global_counter, part_text),
                                text=part_text,
                                page=page.page,
                                section=table_section,
                                document=page.document,
                                chunk_type="table",
                                token_estimate=estimate_tokens(part_text),
                            )
                        )

    return chunks
