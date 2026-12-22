import React from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  GraduationCap,
  LayoutGrid,
  MessageSquare,
  Moon,
  Plus,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { NAV_TOPICS } from '../data/topics.js';

const ICON_MAP = {
  LayoutGrid,
  CalendarCheck,
  ClipboardList,
  Award,
  BookOpen,
  GraduationCap,
  ShieldAlert,
};

export default function Sidebar({
  open,
  onClose,
  darkMode,
  onToggleTheme,
  conversations,
  activeConversationId,
  isLoading = false,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onSelectTopic,
}) {
  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-sm lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[272px] shrink-0 flex flex-col
          bg-white dark:bg-navy-900 border-r border-slate-200 dark:border-white/[0.07]
          transition-transform duration-200 ease-out
          ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-200/80 dark:border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-cyan-500 flex items-center justify-center shadow-glow">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                CAMPUS<span className="text-violet-600 dark:text-violet-400">GPT</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-none">
                Academic Intelligence
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* New Chat button */}
        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose?.();
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl
              bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500
              text-white text-sm font-medium shadow-md shadow-violet-900/25 transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            New Chat
          </button>
        </div>

        {/* Scrollable nav + history */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-5">
          {/* Topic shortcuts */}
          <div>
            <div className="px-2.5 mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Regulation Topics
            </div>
            <nav className="space-y-0.5">
              {NAV_TOPICS.map((topic) => {
                const Icon = ICON_MAP[topic.icon] || BookOpen;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      onSelectTopic(topic);
                      onClose?.();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[13px] font-medium
                      text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white
                      hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50 disabled:cursor-not-allowed
                      transition-colors group"
                  >
                    <Icon className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500 group-hover:text-violet-500 dark:group-hover:text-violet-400 transition-colors" />
                    <span className="truncate">{topic.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Recent conversations */}
          <div>
            <div className="px-2.5 mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Recent Conversations
            </div>
            {conversations.length === 0 ? (
              <div className="px-2.5 py-3 text-xs text-slate-400 dark:text-slate-500">
                No conversations yet. Ask a regulation question to get started.
              </div>
            ) : (
              <div className="space-y-0.5">
                {conversations.map((conv) => {
                  const active = conv.id === activeConversationId;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                        active
                          ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(conv.id);
                          onClose?.();
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left text-[12.5px]"
                      >
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{conv.title || 'Untitled Chat'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteConversation(conv.id);
                        }}
                        className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-rose-500/15 hover:text-rose-500 transition-all"
                        aria-label="Delete conversation"
                        title="Delete conversation"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom theme toggle */}
        <div className="p-3 border-t border-slate-200/80 dark:border-white/[0.06]">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium
              text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-navy-800/80
              hover:bg-slate-200/70 dark:hover:bg-navy-700/80 transition-colors"
          >
            <span className="flex items-center gap-2">
              {darkMode ? (
                <Moon className="w-4 h-4 text-violet-400" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500" />
              )}
              {darkMode ? 'Dark Mode' : 'Light Mode'}
            </span>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {darkMode ? 'Navy' : 'Light'}
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
