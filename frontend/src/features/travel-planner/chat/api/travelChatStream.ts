import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';

export type TravelChatMessage = {
  id?: string;
  role: 'assistant' | 'user';
  content: string;
};

export type TravelStreamRequest = {
  client_request_id?: string;
  chat_history: TravelChatMessage[];
  current_graph: BackendTravelGraph | Record<string, unknown>;
};

export type TravelChatStreamEvent =
  | { type: 'stream.started'; stream_id: string; protocol_version: string; client_request_id?: string | null }
  | { type: 'status'; stream_id: string; stage: string; message: string }
  | { type: 'assistant.delta'; stream_id: string; delta: string }
  | { type: 'graph.updated'; stream_id: string; mode: 'replace'; graph: unknown }
  | { type: 'stream.completed'; stream_id: string; finish_reason: 'stop' }
  | { type: 'stream.error'; stream_id: string; code: string; message: string; retryable: boolean };

const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

export function parseTravelStreamEvent(rawEvent: string): TravelChatStreamEvent | undefined {
  const eventName = rawEvent.match(/^event:\s*(.+)$/m)?.[1]?.trim();
  const rawData = rawEvent.match(/^data:\s*(.+)$/m)?.[1];
  if (!eventName || !rawData) return undefined;

  const supportedEvents = new Set([
    'stream.started',
    'status',
    'assistant.delta',
    'graph.updated',
    'stream.completed',
    'stream.error',
  ]);
  if (!supportedEvents.has(eventName)) return undefined;

  return { type: eventName, ...JSON.parse(rawData) } as TravelChatStreamEvent;
}

export async function streamTravelChat(
  request: TravelStreamRequest,
  onEvent: (event: TravelChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/v1/travel/stream`, {
    method: 'POST',
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Не удалось открыть поток ответа (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let streamError: string | undefined;

  const emit = (rawEvent: string) => {
    const event = parseTravelStreamEvent(rawEvent);
    if (!event) return;
    onEvent(event);
    if (event.type === 'stream.error') streamError = event.message;
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const messages = buffer.split(/\r?\n\r?\n/);
    buffer = messages.pop() ?? '';
    messages.forEach(emit);
    if (done) break;
  }

  if (buffer.trim()) emit(buffer);
  if (streamError) throw new Error(streamError);
}
