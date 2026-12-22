import React, { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Layers,
  ShieldCheck,
} from 'lucide-react';

const STRENGTH_STYLES = {
  high: {
    label: 'High Retrieval Match',
    classes:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  },
  moderate: {
    label: 'Moderate Retrieval Match',
    classes:
      'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
  },
  low: {
    label: 'Low Retrieval Match',
    classes:
      'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25',
  },
  none: {
    label: 'No Supporting Evidence',
    classes:
      'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20',
  },
};

export default function SourceCitation({
  sources = [],
  evidenceStrength = 'none',
  evidenceNote = '',
  onOpenCitation,
}) {
  const [expanded, setExpanded] = useState(false);

  if (!sources.length) return null;

  const badge = STRENGTH_STYLES[evidenceStrength] || STRENGTH_STYLES.low;

  return (
    <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
      {/* Header row with retrieval-quality indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <BookOpen className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400" />
          Verified Sources ({sources.length})
        </div>

        <span
          className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${badge.classes}`}
          title={evidenceNote || 'Retrieval-quality indicator based on FAISS cosine similarity and BM25 overlap.'}
        >
          <ShieldCheck className="w-3 h-3" />
          {badge.label}
        </span>
      </div>

      {/* Clickable citation chips */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {sources.map((src, idx) => (
          <button
            key={src.chunk_id || `${src.document}-${src.page}-${idx}`}
            type="button"
            onClick={() => onOpenCitation?.(src)}
            className="group text-left p-2.5 rounded-xl bg-slate-50 dark:bg-navy-800/70
              border border-slate-200/80 dark:border-white/[0.07]
              hover:border-violet-500/45 hover:bg-violet-500/[0.04] transition-all"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100">
                  <FileText className="w-3.5 h-3.5 shrink-0 text-violet-500 dark:text-violet-400" />
                  <span className="truncate">{src.document}</span>
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[10.5px] font-mono">
                    Page {src.page}
                  </span>
                </div>
                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                  Section: {src.section}
                </div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400 group-hover:text-violet-400 transition-colors mt-0.5" />
            </div>
          </button>
        ))}
      </div>

      {/* Expandable supporting evidence */}
      <div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-600 dark:text-violet-400 hover:text-violet-500 transition-colors"
        >
          <Layers className="w-3.5 h-3.5" />
          {expanded ? 'Hide supporting evidence' : 'View supporting evidence'}
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {expanded && (
          <div className="mt-2.5 space-y-2 animate-fade-in">
            {evidenceNote && (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 italic">
                Retrieval quality note: {evidenceNote}
              </p>
            )}
            {sources.map((src, idx) => (
              <div
                key={`ev-${src.chunk_id || idx}`}
                className="p-3 rounded-xl bg-slate-100/80 dark:bg-navy-950/80 border border-slate-200/80 dark:border-white/[0.06]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-1.5">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    [{idx + 1}] {src.document} — Page {src.page} • {src.section}
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                    Semantic: {Number.isFinite(src.semantic_score) ? src.semantic_score.toFixed(2) : '—'} | BM25: {Number.isFinite(src.bm25_score) ? src.bm25_score.toFixed(2) : '—'} | RRF: {Number.isFinite(src.rrf_score) ? src.rrf_score.toFixed(4) : '—'}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-slate-600 dark:text-slate-300 max-h-48 overflow-y-auto">
                  {src.snippet}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
