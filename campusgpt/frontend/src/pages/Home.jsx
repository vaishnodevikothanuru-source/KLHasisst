import React, { useCallback, useEffect, useRef, useState } from 'react';
import ChatInput from '../components/ChatInput.jsx';
import ChatWindow from '../components/ChatWindow.jsx';
import Header from '../components/Header.jsx';
import PDFViewer from '../components/PDFViewer.jsx';
import Sidebar from '../components/Sidebar.jsx';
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
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function Home() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved ? saved === 'dark' : true;
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [activeCitation, setActiveCitation] = useState(null);

  const [health, setHealth] = useState(null);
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
    localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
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

  const refreshStatus = useCallback(async () => {
    try {
      const [h, d] = await Promise.all([fetchHealth(), fetchDocuments()]);
      setHealth(h);
      setDocuments(d.documents || []);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsLoading(false);
    setActiveConversationId(null);
    setInputValue('');
  };

  const handleDeleteConversation = (id) => {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
  };

  const handleClearChat = () => {
    if (!activeConversationId) return;
    abortRef.current?.abort();
    setIsLoading(false);
    setConversations((prev) =>
      prev.map((c) => (c.id === activeConversationId ? { ...c, messages: [] } : c))
    );
  };

  const updateAssistantMessage = (convId, msgId, updater) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => (m.id === msgId ? updater(m) : m)),
        };
      })
    );
  };

  const handleSend = async (explicitText) => {
    const question = (explicitText ?? inputValue).trim();
    if (!question || isLoading) return;

    setInputValue('');

    // Ensure an active conversation exists
    let convId = activeConversationId;
    const historySnapshot = messages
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
    } else {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, userMessage, placeholderAssistant] }
            : c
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
      await streamQuestion(payload, {
        signal: controller.signal,
        onMetadata: (meta) => {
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
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: (m.content || '') + text,
          }));
        },
        onDone: (final) => {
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
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: err.message || 'Failed to generate an answer.',
            isError: true,
            isStreaming: false,
          }));
        },
      });
    } catch (streamErr) {
      if (streamErr?.name === 'AbortError') {
        updateAssistantMessage(convId, assistantMessageId, (m) => ({
          ...m,
          content: m.content || 'Generation stopped.',
          isStreaming: false,
        }));
      } else {
        // Fallback once to standard POST /api/ask
        try {
          const data = await askQuestion(payload);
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
          const detail =
            err?.response?.data?.detail ||
            streamErr?.message ||
            'Could not connect to the CAMPUSGPT backend. Make sure FastAPI is running on port 8000.';
          updateAssistantMessage(convId, assistantMessageId, (m) => ({
            ...m,
            content: detail,
            isError: true,
            isStreaming: false,
          }));
        }
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleOpenCitation = (citation) => {
    setActiveCitation(citation);
    setPdfOpen(true);
  };

  const handleFeedback = async (message, rating) => {
    if (!activeConversationId) return;
    updateAssistantMessage(activeConversationId, message.id, (m) => ({
      ...m,
      feedback: m.feedback === rating ? null : rating,
    }));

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
        onNewChat={handleNewChat}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setInputValue('');
        }}
        onDeleteConversation={handleDeleteConversation}
        onSelectTopic={(topic) => handleSend(topic.prompt)}
      />

      <main className="flex-1 min-w-0 flex flex-col h-full">
        <Header
          health={health}
          hasMessages={messages.length > 0}
          pdfOpen={pdfOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
          onClearChat={handleClearChat}
          onTogglePdf={() => setPdfOpen((o) => !o)}
          onRefreshHealth={refreshStatus}
        />

        {/* Setup warning banner if backend is degraded */}
        {health && health.status !== 'ok' && (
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

      <PDFViewer
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        documents={documents}
        activeCitation={activeCitation}
      />
    </div>
  );
}
