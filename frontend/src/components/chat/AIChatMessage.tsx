import React, { useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Bot, Check, Copy, User } from 'lucide-react';
import { CitationBadge } from './CitationBadge';
import type { ChatMessage, CitationItem } from '@/types';

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join('');
  if (React.isValidElement(node) && node.props) {
    return extractTextFromChildren((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

const CodeBlockWithCopy: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [copied, setCopied] = useState(false);
  const rawCode = extractTextFromChildren(children);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="relative group my-2.5 rounded-xl overflow-hidden border border-[var(--cc-glass-border)] bg-[var(--cc-code-bg)]"
    >
      <button
        type="button"
        onClick={handleCopy}
        className="absolute right-2.5 top-2 z-10 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] bg-white/10 hover:bg-white/20 text-cc-text opacity-85 hover:opacity-100 transition-opacity"
      >
        {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <pre className="p-3.5 pt-9 overflow-x-auto text-xs font-mono leading-relaxed">{children}</pre>
    </motion.div>
  );
};

const TypingIndicator: React.FC = () => (
  <div className="inline-flex items-center gap-1.5 py-1" aria-label="AI Mentor is analyzing context">
    {[0, 1, 2].map((i) => (
      <motion.span
        key={i}
        className="w-2 h-2 rounded-full bg-cc-cyan"
        animate={{ opacity: [0.3, 1, 0.3], scale: [0.85, 1.15, 0.85] }}
        transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
      />
    ))}
    <span className="text-xs text-cc-text-secondary ml-1.5">Analyzing retrieved source code...</span>
  </div>
);

export const AIChatMessage: React.FC<{
  message: ChatMessage;
  isStreaming?: boolean;
  onCitationClick: (citation: CitationItem) => void;
}> = ({ message, isStreaming = false, onCitationClick }) => {
  const [copiedAll, setCopiedAll] = useState(false);
  const isUser = message.role === 'user';

  const copyResponse = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1400);
  };

  if (isUser) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
        className="flex justify-end"
      >
        <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-[#1F1812] border border-[#FF9B35]/35 px-4 py-3 text-sm text-cc-text shadow-sm">
          <div className="flex items-center gap-2 mb-1 text-[11px] text-cc-text-secondary">
            <User className="w-3.5 h-3.5 text-cc-cyan" />
            <span>You</span>
          </div>
          <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="flex items-start gap-3"
    >
      <div className="w-8 h-8 rounded-xl bg-[#191715] border border-[#D58D70]/35 flex items-center justify-center shrink-0 mt-0.5">
        <Bot className="w-4 h-4 text-cc-cyan" />
      </div>
      <div className="flex-1 min-w-0 cc-glass-panel-secondary rounded-2xl rounded-tl-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-cc-text">CodeCraft AI Mentor</span>
            {message.model_used && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary">
                {message.model_used}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={copyResponse}
            className="inline-flex items-center gap-1 text-[11px] text-cc-text-secondary hover:text-cc-text px-2 py-1 rounded-lg hover:bg-white/5"
          >
            {copiedAll ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copiedAll ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {!message.content && isStreaming ? (
          <TypingIndicator />
        ) : (
          <div className="cc-markdown text-sm">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{
                pre: ({ children }) => <CodeBlockWithCopy>{children}</CodeBlockWithCopy>,
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        )}

        {message.citations && message.citations.length > 0 && (
          <div className="pt-2.5 border-t border-[var(--cc-glass-border)] space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-cc-muted">
              Verified Repository Sources
            </p>
            <div className="flex flex-wrap gap-1.5">
              {message.citations.map((cit, idx) => (
                <CitationBadge
                  key={`${cit.file_path}:${cit.start_line}-${cit.end_line}:${idx}`}
                  citation={cit}
                  onClick={onCitationClick}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};
