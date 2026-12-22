import React from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { SUGGESTED_QUESTIONS } from '../data/topics.js';

export default function SuggestedQuestions({ onSelect }) {
  return (
    <div className="w-full max-w-3xl mx-auto px-4 pt-6 pb-4 animate-fade-in">
      <div className="text-center mb-8">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20 mb-4">
          <Sparkles className="w-3.5 h-3.5" />
          Hybrid RAG • Verified PDF Citations
        </div>
        <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
          Welcome to{' '}
          <span className="bg-gradient-to-r from-violet-500 via-indigo-400 to-cyan-400 bg-clip-text text-transparent">
            CAMPUSGPT
          </span>
        </h2>
        <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
          Your intelligent academic regulations assistant. Every answer is grounded exclusively in the official uploaded university PDFs.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {SUGGESTED_QUESTIONS.map((item, idx) => (
          <button
            key={item.question}
            type="button"
            onClick={() => onSelect(item.question)}
            className={`group text-left p-4 rounded-2xl glass-panel hover:border-violet-500/40
              hover:shadow-glow transition-all duration-200 flex flex-col justify-between gap-3
              ${idx === 4 ? 'sm:col-span-2 lg:col-span-1' : ''}`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                  {item.category}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-violet-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
              <div className="text-[13.5px] font-medium text-slate-800 dark:text-slate-100 leading-snug">
                {item.question}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
