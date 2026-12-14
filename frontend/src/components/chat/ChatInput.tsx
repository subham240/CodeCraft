import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { GlassButton } from '@/components/ui/GlassPrimitives';

export const ChatInput: React.FC<{
  onSend: (message: string) => void;
  disabled?: boolean;
  loading?: boolean;
  placeholder?: string;
}> = ({
  onSend,
  disabled = false,
  loading = false,
  placeholder = 'Ask anything about this repository (Enter to send, Shift+Enter for newline)...',
}) => {
  const [value, setValue] = useState('');

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled || loading) return;
    onSend(trimmed);
    setValue('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="cc-glass-panel rounded-2xl p-2.5 flex items-end gap-2.5">
      <textarea
        rows={2}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled || loading}
        placeholder={placeholder}
        className="flex-1 bg-transparent resize-none px-2 py-1.5 text-sm text-cc-text placeholder:text-cc-muted focus:outline-none max-h-40"
      />
      <GlassButton
        type="button"
        onClick={submit}
        disabled={disabled || loading || !value.trim()}
        size="md"
        className="shrink-0"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        <span>Send</span>
      </GlassButton>
    </div>
  );
};
