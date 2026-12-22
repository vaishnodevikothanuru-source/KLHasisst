import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Check,
  Copy,
  RotateCcw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  User,
} from 'lucide-react';
import SourceCitation from './SourceCitation.jsx';

const MARKDOWN_COMPONENTS = {
  table: ({ node, ...props }) => (
    <div className="overflow-x-auto my-3 rounded-lg">
      <table {...props} />
    </div>
  ),
  a: ({ node, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
};

export default function MessageBubble({
  message,
  onOpenCitation,
  onAskFollowUp,
  onFeedback,
  onRetry,
}) {
  const [copied, setCopied] = useState(false);

  const isUser = message.role === 'user';
  const safeContent = typeof message.content === 'string' ? message.content : String(message.content ?? '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(safeContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for non-HTTPS or restricted clipboard contexts
      try {
        const area = document.createElement('textarea');
        area.value = safeContent;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore if copy is blocked
      }
    }
  };

  if (isUser) {
    return (
      <div className="flex items-start justify-end gap-3 animate-fade-in">
        <div className="max-w-[82%] sm:max-w-[72%] rounded-2xl rounded-tr-sm px-4 py-3 bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-950/20 text-[14.5px] leading-relaxed whitespace-pre-wrap break-words">
          {safeContent}
        </div>
        <div className="w-8 h-8 rounded-xl bg-slate-200 dark:bg-navy-800 border border-slate-300/70 dark:border-white/10 flex items-center justify-center shrink-0">
          <User className="w-4 h-4 text-slate-600 dark:text-slate-300" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 animate-fade-in">
      <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-cyan-500 flex items-center justify-center shrink-0 shadow-sm">
        <Sparkles className="w-4 h-4 text-white" />
      </div>

      <div className="flex-1 min-w-0 max-w-[90%] lg:max-w-[85%]">
        <div
          className={`rounded-2xl rounded-tl-sm px-4 sm:px-5 py-3.5 ${
            message.isError
              ? 'bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-200'
              : 'glass-panel shadow-panel'
          }`}
        >
          {message.isError ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div className="leading-relaxed break-words">{safeContent || 'Failed to generate an answer.'}</div>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={() => onRetry(message)}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-200 border border-rose-500/30 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="campus-prose break-words">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                  {safeContent || (message.isStreaming ? '' : '_No response text._')}
                </ReactMarkdown>
                {message.isStreaming && (
                  <span className="inline-block w-2 h-4 ml-1 bg-violet-500 animate-pulse align-middle rounded-sm" />
                )}
              </div>

              {message.outOfScope && !message.isStreaming && (
                <div className="mt-3 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[12px] text-amber-800 dark:text-amber-300">
                  Out-of-scope protection triggered: no verified supporting evidence was found in the uploaded academic regulations.
                </div>
              )}

              {!message.isStreaming && (
                <SourceCitation
                  sources={message.sources}
                  evidenceStrength={message.evidenceStrength}
                  evidenceNote={message.evidenceNote}
                  onOpenCitation={onOpenCitation}
                />
              )}
            </>
          )}
        </div>

        {/* Action toolbar */}
        {!message.isStreaming && !message.isError && safeContent && (
          <div className="flex flex-wrap items-center justify-between gap-2 mt-2 px-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] font-medium
                  text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white
                  hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onFeedback?.(message, 'up')}
                className={`p-1.5 rounded-md transition-colors ${
                  message.feedback === 'up'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400 hover:text-emerald-500 hover:bg-slate-200/60 dark:hover:bg-white/[0.06]'
                }`}
                aria-label="Helpful answer"
                title="Helpful"
              >
                <ThumbsUp className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onFeedback?.(message, 'down')}
                className={`p-1.5 rounded-md transition-colors ${
                  message.feedback === 'down'
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    : 'text-slate-400 hover:text-rose-500 hover:bg-slate-200/60 dark:hover:bg-white/[0.06]'
                }`}
                aria-label="Unhelpful answer"
                title="Needs improvement"
              >
                <ThumbsDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {message.retrievalTimeMs > 0 && (
              <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                Retrieved {message.retrievalTimeMs}ms
                {message.generationTimeMs > 0 ? ` • Generated ${message.generationTimeMs}ms` : ''}
              </span>
            )}
          </div>
        )}

        {/* Follow-up suggestions */}
        {!message.isStreaming && message.followUpQuestions?.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5 px-1">
            {message.followUpQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onAskFollowUp?.(q)}
                className="text-left text-[12px] px-3 py-1.5 rounded-full
                  bg-white/70 dark:bg-navy-800/80 border border-slate-200 dark:border-white/10
                  text-slate-600 dark:text-slate-300 hover:border-violet-500/50
                  hover:text-violet-700 dark:hover:text-violet-300 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
