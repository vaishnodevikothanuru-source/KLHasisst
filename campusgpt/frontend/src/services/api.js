import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

const client = axios.create({
  baseURL: API_BASE,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function getDocumentUrl(filename) {
  return `${API_BASE}/api/documents/${encodeURIComponent(filename)}`;
}

export async function fetchHealth() {
  const { data } = await client.get('/api/health');
  return data;
}

export async function fetchDocuments() {
  const { data } = await client.get('/api/documents');
  return data;
}

export async function triggerReindex(adminKey = '') {
  const headers = adminKey ? { 'X-Admin-Key': adminKey } : {};
  const { data } = await client.post('/api/reindex', {}, { headers, timeout: 300000 });
  return data;
}

export async function askQuestion(payload) {
  const { data } = await client.post('/api/ask', payload);
  return data;
}

export async function submitFeedback(payload) {
  const { data } = await client.post('/api/feedback', payload);
  return data;
}

/**
 * Stream RAG response via Server-Sent Events (fetch streaming).
 * Falls back cleanly to POST /api/ask if streaming is unavailable.
 */
export async function streamQuestion(payload, { onMetadata, onDelta, onDone, onError, signal }) {
  const response = await fetch(`${API_BASE}/api/ask/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok || !response.body) {
    let detail = `Request failed (${response.status})`;
    try {
      const errJson = await response.json();
      detail = errJson.detail || detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    for (const rawEvent of events) {
      const line = rawEvent.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      let event;
      try {
        event = JSON.parse(line.slice(6));
      } catch {
        continue;
      }

      if (event.type === 'metadata') {
        onMetadata?.(event);
      } else if (event.type === 'delta') {
        onDelta?.(event.text);
      } else if (event.type === 'done') {
        onDone?.(event);
      } else if (event.type === 'error') {
        onError?.(new Error(event.message || 'Streaming error'));
      }
    }
  }
}
