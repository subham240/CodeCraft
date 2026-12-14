import { API_BASE_URL, apiClient, getStoredToken } from './apiClient';
import type { CitationItem, Conversation, ExplainResponse } from '@/types';

export interface StreamCallbacks {
  onMeta?: (meta: { conversation_id: string; citations: CitationItem[]; model_used: string }) => void;
  onStatus?: (statusMessage: string) => void;
  onToken: (token: string) => void;
  onDone?: (payload: { conversation_id: string; message_id: string; usage?: Record<string, number> }) => void;
  onError?: (errorMessage: string) => void;
}

export const chatService = {
  async getHistory(repoId: string): Promise<Conversation[]> {
    const { data } = await apiClient.get<Conversation[]>(`/api/chat/history/${repoId}`);
    return data;
  },

  async clearHistory(repoId: string, conversationId?: string): Promise<{ deleted_conversations: number }> {
    const { data } = await apiClient.delete<{ deleted_conversations: number }>(
      `/api/chat/history/${repoId}`,
      { params: conversationId ? { conversation_id: conversationId } : undefined }
    );
    return data;
  },

  async explainCode(
    repoId: string,
    payload: {
      file_path: string;
      symbol_name?: string;
      start_line?: number;
      end_line?: number;
      question?: string;
    }
  ): Promise<ExplainResponse> {
    const { data } = await apiClient.post<ExplainResponse>(`/api/explain/${repoId}`, payload);
    return data;
  },

  async streamMessage(
    repoId: string,
    payload: { message: string; conversation_id?: string | null; top_k?: number },
    callbacks: StreamCallbacks
  ): Promise<void> {
    const token = getStoredToken();
    const response = await fetch(`${API_BASE_URL}/api/chat/${repoId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ...payload, stream: true }),
    });

    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const errJson = await response.json();
        if (errJson?.detail) detail = errJson.detail;
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(detail);
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Streaming response body is unavailable.');
    }

    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finishedCleanly = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const part of parts) {
        const lines = part.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr);
            if (evt.type === 'meta') {
              callbacks.onMeta?.({
                conversation_id: evt.conversation_id,
                citations: evt.citations || [],
                model_used: evt.model_used || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
              });
            } else if (evt.type === 'status' && evt.detail) {
              callbacks.onStatus?.(evt.detail);
            } else if (evt.type === 'token' && evt.content) {
              callbacks.onToken(evt.content);
            } else if (evt.type === 'done') {
              finishedCleanly = true;
              callbacks.onDone?.({
                conversation_id: evt.conversation_id,
                message_id: evt.message_id,
                usage: evt.usage,
              });
            } else if (evt.type === 'error') {
              finishedCleanly = true;
              callbacks.onError?.(evt.detail || 'Streaming error occurred.');
            }
          } catch {
            // ignore malformed frame
          }
        }
      }
    }

    if (!finishedCleanly) {
      callbacks.onError?.('Streaming connection closed before completion. Please retry.');
    }
  },
};
