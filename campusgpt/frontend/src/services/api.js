const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/**
 * Safely turn FastAPI error payloads (string or 422 validation array) into text.
 */
export function formatErrorDetail(detail, fallback = 'Request failed') {
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item?.msg) return item.msg.replace(/^Value error,\s*/i, '');
        return '';
      })
      .filter(Boolean);
    return msgs.length > 0 ? msgs.join(' ') : fallback;
  }
  if (typeof detail === 'object' && typeof detail.message === 'string') {
    return detail.message;
  }
  return fallback;
}

async function readErrorMessage(response) {
  const fallback = `Request failed (${response.status})`;
  try {
    const data = await response.json();
    return formatErrorDetail(data?.detail, fallback);
  } catch {
    return fallback;
  }
}

async function requestJson(path, { method = 'GET', body, headers = {}, timeoutMs = 60000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ApiError(await readErrorMessage(response), response.status);
    }

    return await response.json();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check if the backend server is responding.', 408);
    }
    throw new ApiError('Could not reach the CAMPUSGPT backend server.', 0);
  } finally {
    clearTimeout(timer);
  }
}

export function getDocumentUrl(filename) {
  return `${API_BASE}/api/documents/${encodeURIComponent(filename)}`;
}

export function fetchHealth() {
  return requestJson('/api/health', { timeoutMs: 8000 });
}

export function fetchDocuments() {
  return requestJson('/api/documents', { timeoutMs: 10000 });
}

export function triggerReindex(adminKey = '') {
  const headers = adminKey ? { 'X-Admin-Key': adminKey } : {};
  return requestJson('/api/reindex', {
    method: 'POST',
    body: {},
    headers,
    timeoutMs: 300000,
  });
}

export function askQuestion(payload) {
  return requestJson('/api/ask', {
    method: 'POST',
    body: payload,
    timeoutMs: 60000,
  });
}

export function submitFeedback(payload) {
  return requestJson('/api/feedback', {
    method: 'POST',
    body: payload,
    timeoutMs: 10000,
  });
}

function processSseBlock(rawBlock, { onMetadata, onDelta, onDone, onError }) {
  const dataLines = rawBlock
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart());

  if (!dataLines.length) return false;

  let event;
  try {
    event = JSON.parse(dataLines.join('\n'));
  } catch {
    return false;
  }

  if (event.type === 'metadata') {
    onMetadata?.(event);
    return false;
  }
  if (event.type === 'delta') {
    onDelta?.(event.text);
    return false;
  }
  if (event.type === 'done') {
    onDone?.(event);
    return true;
  }
  if (event.type === 'error') {
    onError?.(new Error(event.message || 'Streaming error'));
    return true;
  }
  return false;
}

/**
 * Stream RAG response via Server-Sent Events (fetch streaming).
 * Returns true if a terminal event ("done" or "error") was received.
 */
export async function streamQuestion(payload, { onMetadata, onDelta, onDone, onError, signal }) {
  let response;
  try {
    response = await fetch(`${API_BASE}/api/ask/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Could not connect to the CAMPUSGPT backend. Make sure FastAPI is running on port 8000.', 0);
  }

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), response.status);
  }

  if (!response.body) {
    throw new ApiError('Streaming is not supported by this browser.', 501);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedTerminal = false;
  const callbacks = { onMetadata, onDelta, onDone, onError };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        if (processSseBlock(block, callbacks)) {
          receivedTerminal = true;
        }
      }
    }

    // Flush any trailing SSE event lacking a closing double newline
    const remainder = buffer.trim();
    if (remainder && processSseBlock(remainder, callbacks)) {
      receivedTerminal = true;
    }
  } finally {
    reader.releaseLock();
  }

  return receivedTerminal;
}
