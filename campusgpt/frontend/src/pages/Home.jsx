import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import ChatInput from '../components/ChatInput.jsx';
import ChatWindow from '../components/ChatWindow.jsx';
import Header from '../components/Header.jsx';
import Sidebar from '../components/Sidebar.jsx';

const PDFViewer = lazy(() => import('../components/PDFViewer.jsx'));
import {
  askQuestion,
  fetchDocuments,
  fetchHealth,
  streamQuestion,
  submitFeedback,
} from '../services/api.js';

const STORAGE_KEY = 'campusgpt_conversations_v1';
const THEME_KEY = 'campusgpt_theme_v1';

function createId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadSavedConversations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => c && typeof c === 'object' && Array.isArray(c.messages))
      .map((c) => ({
        ...c,
        messages: c.messages.map(({ isStreaming, ...rest }) => rest),
      }));
  } catch {
    return [];
  }
}

export default function Home() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [activeCitation, setActiveCitation] = useState(null);

  const [health, setHealth] = useState(null);
  const [backendState, setBackendState] = useState('connecting'); // connecting | online | degraded | offline
  const [statusRefreshing, setStatusRefreshing] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [documentFilter, setDocumentFilter] = useState('');

  const [conversations, setConversations] = useState(loadSavedConversations);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Searching academic regulations...');

  const abortRef = useRef(null);

  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const messages = activeConversation?.messages || [];

  // Apply Tailwind dark class
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  // Persist conversation history (without transient streaming flags)
  useEffect(() => {
    const clean = conversations.map((c) => ({
      ...c,
      messages: c.messages.map(({ isStreaming, ...rest }) => rest),
    }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean.slice(0, 30)));
    } catch {
      // Ignore quota errors
    }
  }, [conversations]);

  // Abort any active stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const stopActiveStream = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsLoading(false);
  }, []);

  const refreshStatus = useCallback(async () => {
    setStatusRefreshing(true);
    try {
      const [h, d] = await Promise.all([fetchHealth(), fetchDocuments()]);
      const docs = Array.isArray(d?.documents) ? d.documents : [];
      setHealth(h);
      setDocuments(docs);
      setDocumentFilter((prev) => (prev && docs.some((doc) => doc.filename === prev) ? prev : ''));
      setBackendState(h?.status === 'ok' ? 'online' : 'degraded');
    } catch {
      setHealth(null);
      setBackendState('offline');
    } finally {
      setStatusRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handleNewChat = () => {
    stopActiveStream();
    setActiveConversationId(null);
    setInputValue('');
  };

  const handleSelectConversation = (id) => {
    if (id !== activeConversationId) {
      stopActiveStream();
    }
    setActiveConversationId(id);
    setInputValue('');
  };

  const handleDeleteConversation = (id) => {
    if (activeConversationId === id) {
      stopActiveStream();
      setActiveConversationId(null);
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
  };

  const handleClearChat = () => {
    if (!activeConversationId) return;
    stopActiveStream();
    setConversations((prev) =>
      prev.map((c) => (c.id === activeConversationId ? { ...c, messages: [] } : c))
    );
  };

  const updateAssistantMessage = useCallback((convId, msgId, updater) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => (m.id === msgId ? updater(m) : m)),
        };
      })
    );
  }, []);

  const handleSend = async (explicitText, { baseMessages } = {}) => {
    const question = (explicitText ?? inputValue).trim();
    if (question.length < 2 || isLoading) return;

    setInputValue('');

    let convId = activeConversationId;
    const sourceMessages = baseMessages ?? messages;
    const historySnapshot = sourceMessages
      .filter((m) => !m.isError && m.content)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMessage = {
      id: createId('u'),
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
    };

    const assistantMessageId = createId('a');
    const placeholderAssistant = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      sources: [],
      evidenceStrength: 'none',
      evidenceNote: '',
      followUpQuestions: [],
      outOfScope: false,
      isStreaming: true,
      createdAt: new Date().toISOString(),
    };

    if (!convId) {
      convId = createId('conv');
      const newConv = {
        id: convId,
        title: question.length > 42 ? `${question.slice(0, 42)}…` : question,
        createdAt: new Date().toISOString(),
        messages: [userMessage, placeholderAssistant],
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
    } else if (baseMessages) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId ? { ...c, messages: [...baseMessages, userMessage, placeholderAssistant] } : c
        )
      );
    } else {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId ? { ...c, messages: [...c.messages, userMessage, placeholderAssistant] } : c
        )
      );
    }

    setIsLoading(true);
    setLoadingStage('Searching academic regulations...');

    const controller = new AbortController();
    abortRef.current = controller;

    const payload = {
      question,
      history: historySnapshot,
      document_filter: documentFilter || null,
    };

    try {
      const receivedTerminal = await streamQuestion(payload, {
        signal: controller.signal,
        onMetadata: (meta) => {
          if (abortRef.current !== controller) return;
          setLoadingStage('Generating grounded answer...');
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            sources: meta.sources || [],
            evidenceStrength: meta.evidence_strength || 'none',
            evidenceNote: meta.evidence_note || '',
            retrievalTimeMs: meta.retrieval_time_ms || 0,
          }));
        },
        onDelta: (text) => {
          if (abortRef.current !== controller) return;
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: (m.content || '') + text,
          }));
        },
        onDone: (final) => {
          if (abortRef.current !== controller) return;
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: final.answer || m.content,
            sources: final.sources || [],
            evidenceStrength: final.evidence_strength || 'none',
            evidenceNote: final.evidence_note || '',
            followUpQuestions: final.follow_up_questions || [],
            outOfScope: Boolean(final.out_of_scope),
            retrievalTimeMs: final.retrieval_time_ms || m.retrievalTimeMs || 0,
            generationTimeMs: final.generation_time_ms || 0,
            isStreaming: false,
          }));
        },
        onError: (err) => {
          if (abortRef.current !== controller) return;
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: err.message || 'Failed to generate an answer.',
            isError: true,
            isStreaming: false,
          }));
        },
      });

      if (!receivedTerminal && abortRef.current === controller) {
        updateAssistantMessage(convId, assistantMessageId, (m) => ({
          ...m,
          content: m.content || 'The response stream ended unexpectedly. Please try again.',
          isError: !m.content,
          isStreaming: false,
        }));
      }
    } catch (streamErr) {
      if (streamErr?.name === 'AbortError' || abortRef.current !== controller) {
        updateAssistantMessage(convId, assistantMessageId, (m) => ({
          ...m,
          content: m.content || 'Generation stopped.',
          isStreaming: false,
        }));
      } else if ([404, 405, 501].includes(streamErr?.status)) {
        // Fall back only when the streaming endpoint itself is unavailable
        try {
          const data = await askQuestion(payload);
          if (abortRef.current !== controller) return;
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: data.answer,
            sources: data.sources || [],
            evidenceStrength: data.evidence_strength || 'none',
            evidenceNote: data.evidence_note || '',
            followUpQuestions: data.follow_up_questions || [],
            outOfScope: Boolean(data.out_of_scope),
            retrievalTimeMs: data.retrieval_time_ms || 0,
            generationTimeMs: data.generation_time_ms || 0,
            isStreaming: false,
          }));
        } catch (err) {
          if (abortRef.current !== controller) return;
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: err?.message || 'Could not connect to the CAMPUSGPT backend.',
            isError: true,
            isStreaming: false,
          }));
        }
      } else {
        if (streamErr?.status === 0) {
          setBackendState('offline');
        }
        updateAssistantMessage(convId, assistantMessageId, (m) => ({
          ...m,
          content:
            streamErr?.message ||
            'Could not connect to the CAMPUSGPT backend. Make sure FastAPI is running on port 8000.',
          isError: true,
          isStreaming: false,
        }));
      }
    } finally {
      if (abortRef.current === controller) {
        setIsLoading(false);
        abortRef.current = null;
      }
    }
  };

  const handleRetry = (failedMessage) => {
    if (!activeConversationId || isLoading) return;
    const msgIndex = messages.findIndex((m) => m.id === failedMessage.id);
    if (msgIndex <= 0) return;
    const prevUser = messages[msgIndex - 1];
    if (prevUser?.role !== 'user' || !prevUser.content) return;
    handleSend(prevUser.content, { baseMessages: messages.slice(0, msgIndex - 1) });
  };

  const handleStop = () => {
    stopActiveStream();
  };

  const handleOpenCitation = (citation) => {
    setActiveCitation({ ...citation, requestedAt: Date.now() });
    setPdfOpen(true);
  };

  const handleFeedback = async (message, rating) => {
    if (!activeConversationId) return;
    const isUnvoting = message.feedback === rating;
    const nextRating = isUnvoting ? null : rating;

    updateAssistantMessage(activeConversationId, message.id, (m) => ({
      ...m,
      feedback: nextRating,
    }));

    if (isUnvoting) return;

    const msgIndex = messages.findIndex((m) => m.id === message.id);
    const prevUser = msgIndex > 0 ? messages[msgIndex - 1] : null;
    try {
      await submitFeedback({
        question: prevUser?.content || '',
        answer_preview: (message.content || '').slice(0, 300),
        rating,
      });
    } catch {
      // Non-critical feedback logging
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-navy-950 text-slate-900 dark:text-slate-100 ambient-bg">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        isLoading={isLoading}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onSelectTopic={(topic) => handleSend(topic.prompt)}
      />

      <main className="flex-1 min-w-0 flex flex-col h-full">
        <Header
          health={health}
          backendState={backendState}
          statusRefreshing={statusRefreshing}
          hasMessages={messages.length > 0}
          pdfOpen={pdfOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
          onClearChat={handleClearChat}
          onTogglePdf={() => setPdfOpen((o) => !o)}
          onRefreshHealth={refreshStatus}
        />

        {backendState === 'offline' && (
          <div className="shrink-0 px-4 lg:px-6 py-2 bg-rose-500/10 border-b border-rose-500/20 text-[12px] text-rose-800 dark:text-rose-300">
            <strong>Backend offline:</strong> Start FastAPI in <code className="font-mono">campusgpt/backend</code> on port 8000, then click refresh.
          </div>
        )}

        {backendState === 'degraded' && health && (
          <div className="shrink-0 px-4 lg:px-6 py-2 bg-amber-500/10 border-b border-amber-500/20 text-[12px] text-amber-800 dark:text-amber-300">
            <strong>Setup needed:</strong> {health.detail}
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col">
          <ChatWindow
            messages={messages}
            isLoading={isLoading}
            loadingStage={loadingStage}
            onSelectSuggestion={(q) => handleSend(q)}
            onOpenCitation={handleOpenCitation}
            onFeedback={handleFeedback}
            onRetry={handleRetry}
          />
          <ChatInput
            value={inputValue}
            onChange={setInputValue}
            onSubmit={() => handleSend()}
            onStop={handleStop}
            isLoading={isLoading}
            documents={documents}
            documentFilter={documentFilter}
            onDocumentFilterChange={setDocumentFilter}
          />
        </div>
      </main>

      {pdfOpen && (
        <Suspense
          fallback={
            <aside className="fixed inset-0 z-50 xl:static xl:inset-auto xl:z-20 w-full xl:w-[46%] xl:max-w-[680px] shrink-0 flex items-center justify-center bg-slate-100 dark:bg-navy-900 border-l border-slate-200 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400">
              Loading PDF viewer...
            </aside>
          }
        >
          <PDFViewer
            open={pdfOpen}
            onClose={() => setPdfOpen(false)}
            documents={documents}
            activeCitation={activeCitation}
          />
        </Suspense>
      )}
    </div>
  );
}
