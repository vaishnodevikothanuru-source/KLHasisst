import React from 'react';
import { FileText, Menu, RefreshCw, Trash2 } from 'lucide-react';

const STATUS_CONFIG = {
  connecting: {
    pill: 'bg-slate-100 dark:bg-white/5 text-slate-500 border-slate-200 dark:border-white/10',
    dot: 'bg-slate-400 animate-pulse',
    label: () => 'Connecting...',
  },
  offline: {
    pill: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25',
    dot: 'bg-rose-500',
    label: () => 'Backend offline',
  },
  degraded: {
    pill: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
    dot: 'bg-amber-500',
    label: (health) => (health?.index_loaded ? 'API key needed' : 'Documents not indexed'),
  },
  online: {
    pill: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
    dot: 'bg-emerald-500',
    label: (health) => `${health?.total_chunks ?? 0} chunks indexed`,
  },
};

export default function Header({
  health,
  backendState = 'connecting',
  statusRefreshing = false,
  hasMessages,
  pdfOpen,
  onOpenSidebar,
  onClearChat,
  onTogglePdf,
  onRefreshHealth,
}) {
  const status = STATUS_CONFIG[backendState] || STATUS_CONFIG.connecting;

  return (
    <header className="shrink-0 h-16 px-4 lg:px-6 flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/[0.07] bg-white/75 dark:bg-navy-950/75 backdrop-blur-xl">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            Your Academic Regulations. Simplified by AI.
          </h1>
          <div className="flex items-center gap-2 mt-0.5">
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border ${status.pill}`}
              title={health?.detail || (backendState === 'offline' ? 'Could not reach FastAPI server on port 8000.' : 'Backend RAG status')}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
              {status.label(health)}
            </span>
            <button
              type="button"
              onClick={onRefreshHealth}
              disabled={statusRefreshing}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 rounded transition-colors disabled:opacity-50"
              title="Refresh backend status"
              aria-label="Refresh backend status"
            >
              <RefreshCw className={`w-3 h-3 ${statusRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {hasMessages && (
          <button
            type="button"
            onClick={onClearChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
              text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10
              hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
            title="Clear current conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePdf}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            pdfOpen
              ? 'bg-violet-600 text-white border-violet-500 shadow-sm shadow-violet-900/30'
              : 'text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{pdfOpen ? 'Hide PDF' : 'View PDF'}</span>
        </button>
      </div>
    </header>
  );
}
