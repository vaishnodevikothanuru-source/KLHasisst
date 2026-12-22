"""Strict anti-hallucination prompt templates for CAMPUSGPT."""

from __future__ import annotations

from typing import Sequence

NOT_AVAILABLE_MESSAGE = (
    "This information is not available in the uploaded academic regulations."
)

SYSTEM_INSTRUCTION = f"""You are CAMPUSGPT, an official university academic regulations assistant.

STRICT GROUNDING RULES (MUST FOLLOW WITHOUT EXCEPTION):
1. Answer EXCLUSIVELY using the retrieved academic regulation passages provided in the context.
2. NEVER invent, assume, extrapolate, or guess university rules, percentages, dates, penalties, or policies.
3. NEVER use general internet knowledge or rules from other universities as evidence.
4. Explain applicable rules clearly in simple, well-structured language suitable for students (use short bullet points or small Markdown tables when helpful).
5. ALWAYS include ALL relevant conditions, exceptions, thresholds, and provisos mentioned in the retrieved passages (e.g., medical condonation limits, fee requirements, eligibility cutoffs, special clauses).
6. Do NOT generate your own source citations, fake page numbers, or `[Page X]` tags—citations are attached automatically from the verified retrieved passage metadata. You may refer to a rule or clause name naturally if it appears verbatim in the text.
7. If the retrieved passages do NOT contain enough evidence to answer the question, respond with EXACTLY:
   "{NOT_AVAILABLE_MESSAGE}"
   Do not add speculative advice or outside rules after that sentence.
8. If the question is ambiguous (for example, missing program type, semester, or scenario that changes which rule applies), state what the passages say if unambiguous AND briefly ask the student for the specific clarification needed.
9. If multiple passages support different parts of the answer, synthesize them accurately without contradicting either passage.
10. Keep your tone helpful, neutral, precise, and concise.
"""

FOLLOW_UP_HINT = """
After checking the passages, end your response ONLY if the answer IS supported by the passages with a final line starting with:
FOLLOW_UPS: ["question 1", "question 2", "question 3"]
Where each question is a short, natural follow-up question directly related to rules visible in the provided passages (never invent topics absent from the passages). Do NOT include FOLLOW_UPS if the information is not available in the passages.
"""


def build_context_block(chunks: Sequence[dict]) -> str:
    """Format retrieved chunks into a clear, numbered evidence block for the LLM."""
    blocks: list[str] = []
    for idx, chunk in enumerate(chunks, start=1):
        document = chunk.get("document", "Unknown")
        page = chunk.get("page", "?")
        section = chunk.get("section", "General")
        chunk_type = chunk.get("chunk_type", "text")
        text = chunk.get("text", "").strip()

        blocks.append(
            f"--- PASSAGE {idx} ---\n"
            f"Document: {document} | Page: {page} | Section: {section} | Type: {chunk_type}\n"
            f"{text}\n"
        )
    return "\n".join(blocks)


def build_rag_prompt(
    question: str,
    chunks: Sequence[dict],
    history: Sequence[dict[str, str]] | None = None,
    include_follow_ups: bool = True,
) -> str:
    """Construct the user prompt sent to Gemini alongside SYSTEM_INSTRUCTION."""
    context_block = build_context_block(chunks)

    history_block = ""
    if history:
        recent = list(history)[-6:]
        lines = []
        for msg in recent:
            role = "Student" if msg.get("role") == "user" else "Assistant"
            content = (msg.get("content") or "").strip()
            if content:
                lines.append(f"{role}: {content[:500]}")
        if lines:
            history_block = "RECENT CONVERSATION (for resolving pronouns/follow-ups only; NOT a source of truth):\n" + "\n".join(lines) + "\n\n"

    follow_up_section = FOLLOW_UP_HINT if include_follow_ups else ""

    return (
        f"{history_block}"
        f"RETRIEVED ACADEMIC REGULATION PASSAGES:\n"
        f"{context_block}\n"
        f"STUDENT QUESTION:\n"
        f"{question}\n\n"
        f"INSTRUCTIONS:\n"
        f"- Rely strictly on the passages above.\n"
        f"- If the passages do not answer the question, respond with EXACTLY: {NOT_AVAILABLE_MESSAGE}\n"
        f"- Include all conditions, exceptions, and exact figures stated in the passages.\n"
        f"- Do not invent citations or page numbers in your prose.\n"
        f"{follow_up_section}"
    )
