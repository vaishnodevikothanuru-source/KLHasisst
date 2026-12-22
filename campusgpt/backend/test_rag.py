"""Evaluation script sending the 10 official test queries + 5 robustness queries through the real RAG pipeline.

No answers are hardcoded — every query is executed live against the indexed PDF and LLM.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from rag_pipeline import RAGPipeline

# Exact 10 official test queries from the GENesis AI 1.0 Hackathon handout.
OFFICIAL_TEST_QUERIES = [
    {
        "id": "Q01",
        "category": "official",
        "question": "What is the minimum attendance needed for course promotion and to write the semester-end exam?",
    },
    {
        "id": "Q02",
        "category": "official",
        "question": "I have 78% attendance because of a medical emergency. Can I write the semester-end exam, what must I do, and will I get attendance marks?",
    },
    {
        "id": "Q03",
        "category": "official",
        "question": "In the College of Engineering, how are marks split between Semester-In and Semester-End evaluation, and what is needed to pass?",
    },
    {
        "id": "Q04",
        "category": "official",
        "question": "Under absolute grading, what letter grade and grade point does 72% get? When can relative grading be used?",
    },
    {
        "id": "Q05",
        "category": "official",
        "question": "What are the conditions for First Class with Distinction, and does taking a supplementary exam affect it?",
    },
    {
        "id": "Q06",
        "category": "official",
        "question": "Who is eligible for a betterment exam, and how does it affect an Honors degree?",
    },
    {
        "id": "Q07",
        "category": "official",
        "question": "What is the maximum number of credits I can register for in a regular semester and in the summer term?",
    },
    {
        "id": "Q08",
        "category": "official",
        "question": "What is the difference between a Minor degree and a Double Major in additional credits required?",
    },
    {
        "id": "Q09",
        "category": "official",
        "question": "What are the penalties for copying from unauthorised material and for impersonation in an examination?",
    },
    {
        "id": "Q10",
        "category": "official",
        "question": "Can I change my branch? Who is eligible, and from which semester does the change take effect?",
    },
]

ROBUSTNESS_QUERIES = [
    {
        "id": "R01_paraphrased",
        "category": "paraphrased",
        "question": "What penalty do I face if I cheat during my final test?",
    },
    {
        "id": "R02_multi_section",
        "category": "multi_section",
        "question": "How do attendance shortages and malpractice affect my eligibility to earn Honors or Distinction?",
    },
    {
        "id": "R03_ambiguous",
        "category": "ambiguous",
        "question": "What is the minimum requirement?",
    },
    {
        "id": "R04_out_of_scope",
        "category": "out_of_scope",
        "question": "What is the current tuition fee refund policy for international exchange students at MIT?",
    },
    {
        "id": "R05_no_evidence",
        "category": "no_evidence",
        "question": "What are the hostel curfew timings and mess menu on Sundays?",
    },
]


def main() -> None:
    pipeline = RAGPipeline()
    pipeline.initialize()

    if not pipeline.vector_store.is_loaded:
        print("ERROR: FAISS index is not built. Place KLH_Document.pdf in backend/data/ and run `python ingest.py`.")
        sys.exit(1)

    if not pipeline.gemini_configured:
        print("ERROR: GEMINI_API_KEY is not configured in backend/.env.")
        sys.exit(1)

    all_queries = OFFICIAL_TEST_QUERIES + ROBUSTNESS_QUERIES
    results: list[dict] = []

    print(f"Running {len(all_queries)} live RAG evaluation queries...\n")
    for item in all_queries:
        qid = item["id"]
        question = item["question"]
        t0 = time.perf_counter()
        try:
            resp = pipeline.answer(question)
            elapsed = round((time.perf_counter() - t0) * 1000, 1)
            citations = [
                {
                    "document": s.document,
                    "page": s.page,
                    "section": s.section,
                    "semantic_score": s.semantic_score,
                    "bm25_score": s.bm25_score,
                }
                for s in resp.sources
            ]
            record = {
                "id": qid,
                "category": item["category"],
                "question": question,
                "answer": resp.answer,
                "evidence_strength": resp.evidence_strength,
                "evidence_note": resp.evidence_note,
                "out_of_scope": resp.out_of_scope,
                "sources": citations,
                "latency_ms": elapsed,
            }
            print(f"[{qid}] ({resp.evidence_strength}, {elapsed}ms, {len(citations)} citations)")
            print(f"  Q: {question}")
            print(f"  A: {resp.answer[:220].replace(chr(10), ' ')}{'...' if len(resp.answer) > 220 else ''}")
            if citations:
                top_c = citations[0]
                print(f"  Top citation: {top_c['document']} | Page {top_c['page']} | {top_c['section']}")
            print()
        except Exception as exc:
            record = {
                "id": qid,
                "category": item["category"],
                "question": question,
                "error": str(exc),
            }
            print(f"[{qid}] ERROR: {exc}\n")
        results.append(record)

    out_path = Path(__file__).resolve().parent / "storage" / "evaluation_report.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as handle:
        json.dump(
            {
                "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "total_queries": len(all_queries),
                "results": results,
            },
            handle,
            indent=2,
            ensure_ascii=False,
        )
    print(f"Saved detailed evaluation report to: {out_path}")


if __name__ == "__main__":
    main()
