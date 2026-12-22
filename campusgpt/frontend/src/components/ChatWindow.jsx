import React, { useEffect, useRef } from 'react';
import LoadingAnimation from './LoadingAnimation.jsx';
import MessageBubble from './MessageBubble.jsx';
import SuggestedQuestions from './SuggestedQuestions.jsx';

export default function ChatWindow({
  messages,
  isLoading,
  loadingStage,
  onSelectSuggestion,
  onOpenCitation,
  onFeedback,
  onRetry,
}) {
  const scrollContainerRef = useRef(null);
  const bottomRef = useRef(null);
  const shouldAutoScrollRef = useRef(true);
  const prevCountRef = useRef(messages.length);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 120;
  };

  useEffect(() => {
    const isNewMessage = messages.length !== prevCountRef.current;
    prevCountRef.current = messages.length;

    if (isNewMessage || shouldAutoScrollRef.current) {
      bottomRef.current?.scrollIntoView({
        behavior: isNewMessage ? 'smooth' : 'auto',
        block: 'end',
      });
    }
  }, [messages, isLoading]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto flex items-center justify-center py-6">
        <SuggestedQuestions onSelect={onSelectSuggestion} />
      </div>
    );
  }

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-4 lg:px-6 py-6"
    >
      <div className="max-w-3xl mx-auto space-y-6">
        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            onOpenCitation={onOpenCitation}
            onAskFollowUp={onSelectSuggestion}
            onFeedback={onFeedback}
            onRetry={onRetry}
          />
        ))}
        {isLoading && messages[messages.length - 1]?.role !== 'assistant' && (
          <LoadingAnimation stage={loadingStage} />
        )}
        <div ref={bottomRef} className="h-2" />
      </div>
    </div>
  );
}
