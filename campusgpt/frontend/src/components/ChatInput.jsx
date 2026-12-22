import React, { useEffect, useRef } from 'react';
import { ArrowUp, FileText, Square } from 'lucide-react';

export default function ChatInput({
  value,
  onChange,
  onSubmit,
  onStop,
  isLoading,
  documents = [],
  documentFilter,
  onDocumentFilterChange,
}) {
  const textareaRef = useRef(null);
  const trimmedLen = value.trim().length;
  const canSubmit = !isLoading && trimmedLen >= 2;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSubmit) onSubmit();
    }
  };

  return (
    <div className="shrink-0 px-4 lg:px-6 pb-4 pt-2 bg-gradient-to-t from-slate-50 via-slate-50/95 to-transparent dark:from-navy-950 dark:via-navy-950/95 dark:to-transparent">
      <div className="max-w-3xl mx-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) onSubmit();
          }}
          className="relative rounded-2xl glass-panel border border-slate-200 dark:border-white/[0.11] shadow-panel focus-within:border-violet-500/60 focus-within:ring-2 focus-within:ring-violet-500/15 transition-all"
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything about your academic regulations..."
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-11 text-[14.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-40"
          />

          <div className="absolute bottom-2.5 left-3 right-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {documents.length > 0 && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-navy-800/90 border border-slate-200 dark:border-white/[0.08] text-[11.5px] text-slate-600 dark:text-slate-300 max-w-[200px]">
                  <FileText className="w-3 h-3 shrink-0 text-violet-500 dark:text-violet-400" />
                  <select
                    value={documentFilter}
                    onChange={(e) => onDocumentFilterChange(e.target.value)}
                    className="bg-transparent focus:outline-none truncate max-w-full cursor-pointer text-slate-700 dark:text-slate-200"
                    aria-label="Filter source document"
                  >
                    <option value="" className="bg-white dark:bg-navy-900 text-slate-900 dark:text-slate-100">
                      All PDFs ({documents.length})
                    </option>
                    {documents.map((doc) => (
                      <option
                        key={doc.filename}
                        value={doc.filename}
                        className="bg-white dark:bg-navy-900 text-slate-900 dark:text-slate-100"
                      >
                        {doc.filename}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span className="hidden sm:inline text-[11px] text-slate-400 dark:text-slate-500">
                {trimmedLen === 1 ? 'Enter at least 2 characters' : 'Enter to send • Shift+Enter for new line'}
              </span>
            </div>

            {isLoading ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-rose-500 hover:bg-rose-400 text-white transition-colors shadow-sm"
                title="Stop generation"
                aria-label="Stop generation"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                className="inline-flex items-center justify-center w-8 h-8 rounded-xl
                  bg-gradient-to-br from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500
                  disabled:opacity-40 disabled:cursor-not-allowed text-white transition-all shadow-sm"
                title="Send question"
                aria-label="Send question"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 mt-2">
          Answers are generated exclusively from uploaded university regulation PDFs. Click any citation to inspect the original page.
        </p>
      </div>
    </div>
  );
}
