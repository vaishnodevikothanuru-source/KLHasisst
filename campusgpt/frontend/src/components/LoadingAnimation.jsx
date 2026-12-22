import React from 'react';
import { Sparkles } from 'lucide-react';

export default function LoadingAnimation({ stage = 'Searching academic regulations...' }) {
  return (
    <div className="flex items-start gap-3 animate-fade-in">
      <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center shrink-0 shadow-sm">
        <Sparkles className="w-4 h-4 text-white animate-pulse" />
      </div>
      <div className="glass-panel rounded-2xl rounded-tl-sm px-4 py-3 max-w-md">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse-soft" />
            <span
              className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse-soft"
              style={{ animationDelay: '0.2s' }}
            />
            <span
              className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse-soft"
              style={{ animationDelay: '0.4s' }}
            />
          </div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            {stage}
          </span>
        </div>
      </div>
    </div>
  );
}
