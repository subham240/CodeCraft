import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bot, MessageSquarePlus, Trash2 } from 'lucide-react';
import { AIChatMessage } from '@/components/chat/AIChatMessage';
import { ChatInput } from '@/components/chat/ChatInput';
import { AIOrb, type AIOrbState, NeuralNetwork } from '@/components/motion';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  LoadingState,
  StatusIndicator,
} from '@/components/ui/GlassPrimitives';
import { useRepos } from '@/context/RepoContext';
import { chatService, extractErrorMessage } from '@/services';
import { isRepoUsable, type ChatMessage, type CitationItem, type Conversation } from '@/types';

const SUGGESTED_QUESTIONS = [
  'Explain the complete project architecture.',
  'How does authentication work in this codebase?',
  'Trace the main application execution flow.',
  'Where is the database connection established?',
  'Find potential bugs or missing error handling.',
  'How do I run this project locally?',
];

export const MentorPage: React.FC = () => {
  const { repositories, selectedRepo, selectedRepoId, setSelectedRepoId } = useRepos();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [orbState, setOrbState] = useState<AIOrbState>('idle');
  const [tokenPulse, setTokenPulse] = useState(0);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef<boolean>(true);
  const lastDispatchedQueryRef = useRef<string | null>(null);
  const completedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (completedTimerRef.current) window.clearTimeout(completedTimerRef.current);
    };
  }, []);

  const loadHistory = async (repoId: string, selectConvId?: string) => {
    setLoadingHistory(true);
    setError(null);
    try {
      const list = await chatService.getHistory(repoId);
      setConversations(list);
      if (selectConvId) {
        const match = list.find((c) => c.id === selectConvId);
        if (match) {
          setActiveConvId(match.id);
          setMessages(match.messages || []);
          return;
        }
      }
      if (list.length > 0 && !activeConvId) {
        setActiveConvId(list[0].id);
        setMessages(list[0].messages || []);
      } else if (list.length === 0) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (!selectedRepoId) {
      setConversations([]);
      setMessages([]);
      return;
    }
    setActiveConvId(null);
    void loadHistory(selectedRepoId);
  }, [selectedRepoId]);

  const handleMessagesScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoScrollRef.current = distanceFromBottom < 80;
  };

  useEffect(() => {
    if (streaming && autoScrollRef.current && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  // If navigated with ?q=... from Workspace Insights, dispatch once cleanly
  useEffect(() => {
    const q = searchParams.get('q');
    if (
      q &&
      isRepoUsable(selectedRepo) &&
      !streaming &&
      lastDispatchedQueryRef.current !== q
    ) {
      lastDispatchedQueryRef.current = q;
      setSearchParams({});
      void handleSend(q);
    }
  }, [searchParams, selectedRepo?.id, selectedRepo?.status]);

  const handleSelectConversation = (conv: Conversation) => {
    setActiveConvId(conv.id);
    setMessages(conv.messages || []);
    setError(null);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setError(null);
  };

  const handleClearConversation = async (convId?: string) => {
    if (!selectedRepoId) return;
    try {
      await chatService.clearHistory(selectedRepoId, convId);
      if (!convId || convId === activeConvId) {
        setActiveConvId(null);
        setMessages([]);
      }
      await loadHistory(selectedRepoId);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSend = async (text: string) => {
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) return;
    if (completedTimerRef.current) window.clearTimeout(completedTimerRef.current);
    autoScrollRef.current = true;
    setError(null);
    setLiveStatus(null);
    setLastFailedPrompt(null);
    setStreaming(true);
    setOrbState('thinking');

    const tempUserId = `u-${Date.now()}`;
    const tempAssistantId = `a-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const userMsg: ChatMessage = {
      id: tempUserId,
      conversation_id: activeConvId || 'pending',
      role: 'user',
      content: text,
      citations: [],
      created_at: nowIso,
    };

    const assistantMsg: ChatMessage = {
      id: tempAssistantId,
      conversation_id: activeConvId || 'pending',
      role: 'assistant',
      content: '',
      citations: [],
      model_used: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      created_at: nowIso,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    let resolvedConvId = activeConvId;
    let hadError = false;
    const applyStreamFailure = (errMsg: string) => {
      hadError = true;
      setLiveStatus(null);
      setOrbState('error');
      setError(errMsg);
      setLastFailedPrompt(text);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId && !m.content
            ? { ...m, content: `Unable to complete response: ${errMsg}` }
            : m
        )
      );
    };

    try {
      await chatService.streamMessage(
        selectedRepoId,
        { message: text, conversation_id: activeConvId },
        {
          onMeta: (meta) => {
            resolvedConvId = meta.conversation_id;
            setActiveConvId(meta.conversation_id);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      conversation_id: meta.conversation_id,
                      citations: meta.citations,
                      model_used: meta.model_used,
                    }
                  : m
              )
            );
          },
          onStatus: (statusMessage) => {
            setLiveStatus(statusMessage);
          },
          onToken: (token) => {
            setLiveStatus(null);
            setOrbState('generating');
            setTokenPulse((p) => p + 1);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: m.content + token } : m
              )
            );
          },
          onDone: (done) => {
            resolvedConvId = done.conversation_id;
          },
          onError: (errMsg) => {
            applyStreamFailure(errMsg);
          },
        }
      );
      if (resolvedConvId && !hadError) {
        await loadHistory(selectedRepoId, resolvedConvId);
      } else if (hadError) {
        chatService.getHistory(selectedRepoId).then(setConversations).catch(() => {});
      }
      if (!hadError) {
        setOrbState('completed');
        completedTimerRef.current = window.setTimeout(() => setOrbState('idle'), 1600);
      }
    } catch (err) {
      applyStreamFailure(extractErrorMessage(err, 'Failed getting response from Nemotron 3.5 Super VL 120B.'));
    } finally {
      setLiveStatus(null);
      setStreaming(false);
    }
  };

  const handleCitationClick = (cit: CitationItem) => {
    if (!selectedRepoId) return;
    navigate(
      `/repositories/${selectedRepoId}?file=${encodeURIComponent(cit.file_path)}&start=${cit.start_line}&end=${cit.end_line}`
    );
  };

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="Connect a repository to start AI Mentor"
        description="Once a repository is indexed, you can ask Nemotron 3.5 Super VL 120B anything about its architecture, files, and bugs."
        icon={<Bot className="w-6 h-6" />}
        action={<GlassButton onClick={() => navigate('/repositories?connect=1')}>Connect Repository</GlassButton>}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:h-[calc(100vh-80px)] min-h-[560px] w-full">
      {/* Left Conversation History Sidebar */}
      <GlassCard className="lg:col-span-3 p-3 flex flex-col gap-3 min-h-[180px] overflow-hidden">
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-cc-muted">
            Repository
          </label>
          <select
            value={selectedRepoId || ''}
            onChange={(e) => setSelectedRepoId(e.target.value)}
            className="w-full rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text focus:outline-none"
          >
            {repositories.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name} ({r.status})
              </option>
            ))}
          </select>
          <GlassButton size="sm" onClick={handleNewConversation} className="w-full">
            <MessageSquarePlus className="w-4 h-4" />
            New Conversation
          </GlassButton>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-[var(--cc-glass-border)]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-cc-muted">
            History ({conversations.length})
          </span>
          {conversations.length > 0 && (
            <button
              type="button"
              onClick={() => handleClearConversation()}
              className="text-[11px] text-rose-400 hover:underline"
            >
              Clear All
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {loadingHistory ? (
            <LoadingState message="Loading chats..." />
          ) : conversations.length === 0 ? (
            <p className="text-xs text-cc-muted text-center py-6">No saved conversations yet.</p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group rounded-xl border px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  activeConvId === conv.id
                    ? 'bg-cc-cyan/15 border-cc-cyan/35 text-cc-text'
                    : 'bg-white/[0.03] border-[var(--cc-glass-border)] text-cc-text-secondary hover:bg-white/[0.06]'
                }`}
                onClick={() => handleSelectConversation(conv)}
              >
                <span className="text-xs truncate">{conv.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleClearConversation(conv.id);
                  }}
                  className="opacity-60 group-hover:opacity-100 hover:text-rose-400 p-0.5"
                  title="Delete conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </GlassCard>

      {/* Main Chat Pane */}
      <div className="lg:col-span-9 flex flex-col gap-3 min-h-0">
        {/* Chat Header */}
        <GlassCard className="py-3 px-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <AIOrb state={orbState} tokenPulse={tokenPulse} size="md" />
            <div>
              <h2 className="text-sm font-semibold text-cc-text">
                {selectedRepo?.full_name || 'Select Repository'}
              </h2>
              <p className="text-[11px] text-cc-text-secondary">
                {liveStatus
                  ? liveStatus
                  : orbState === 'thinking'
                  ? 'Retrieving ChromaDB context & reasoning...'
                  : orbState === 'generating'
                  ? 'Streaming grounded response from Nemotron 3.5 Super VL 120B...'
                  : orbState === 'error'
                  ? 'Attention needed — inspect status below'
                  : 'Nemotron 3.5 Super VL 120B • Grounded RAG Mentor'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden md:block">
              <NeuralNetwork
                active={orbState === 'thinking' || orbState === 'generating'}
                compact
                label={orbState === 'thinking' ? 'RAG Active' : undefined}
              />
            </div>
            {selectedRepo && <StatusIndicator status={selectedRepo.status} />}
          </div>
        </GlassCard>

        {/* Chat Messages / Welcome State */}
        <GlassCard className="flex-1 min-h-0 p-0 flex flex-col">
          <div
            ref={scrollContainerRef}
            onScroll={handleMessagesScroll}
            className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4"
          >
            {selectedRepo && !isRepoUsable(selectedRepo) ? (
              <EmptyState
                title={`Repository is currently ${selectedRepo.status}`}
                description={
                  selectedRepo.current_stage_message ||
                  'Wait for indexing to complete before chatting with this repository.'
                }
              />
            ) : messages.length === 0 ? (
              <div className="max-w-3xl mx-auto py-6 text-center space-y-5">
                <div className="flex justify-center">
                  <AIOrb state={orbState} tokenPulse={tokenPulse} size="lg" />
                </div>
                <div>
                  <h3 className="text-2xl font-display font-bold text-cc-text">
                    Let&apos;s understand your codebase.
                  </h3>
                  <p className="text-sm text-cc-text-secondary mt-1.5">
                    Ask anything about your repository. CodeCraft retrieves real AST code chunks and answers with clickable file &amp; line citations.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                  {SUGGESTED_QUESTIONS.map((q, idx) => (
                    <motion.button
                      key={q}
                      type="button"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.04, duration: 0.25 }}
                      onClick={() => handleSend(q)}
                      className="cc-glass-panel-secondary cc-glass-hover rounded-xl p-3.5 text-xs text-cc-text font-medium hover:border-cc-cyan/40"
                    >
                      {q}
                    </motion.button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <AIChatMessage
                  key={msg.id}
                  message={msg}
                  isStreaming={streaming && idx === messages.length - 1 && msg.role === 'assistant'}
                  onCitationClick={handleCitationClick}
                />
              ))
            )}
            <div ref={bottomRef} />
          </div>
        </GlassCard>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-3">
            <span>{error}</span>
            {lastFailedPrompt && !streaming && (
              <GlassButton
                size="sm"
                variant="secondary"
                onClick={() => void handleSend(lastFailedPrompt)}
              >
                Retry
              </GlassButton>
            )}
          </div>
        )}

        <ChatInput
          onSend={handleSend}
          loading={streaming}
          disabled={!isRepoUsable(selectedRepo)}
        />
      </div>
    </div>
  );
};
