import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';

export type ChatHistoryMessage = {
  content: string;
  id: string;
  role: 'assistant' | 'user';
};

export type TravelChatRequest = {
  chatHistory: ChatHistoryMessage[];
  clientRequestId: string;
  currentGraph: BackendTravelGraph;
};

export type TravelChatStreamEvent =
  | { type: 'assistant.delta'; text: string }
  | { type: 'graph.updated'; graph: unknown }
  | { type: 'status'; message: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

type BackendWireEvent = {
  data: unknown;
  event: string;
};

function getApiBaseUrl() {
  return (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');
}

async function openTravelChatStream(request: TravelChatRequest): Promise<Response> {
  return fetch(`${getApiBaseUrl()}/v1/travel/stream`, {
    method: 'POST',
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_request_id: request.clientRequestId,
      chat_history: request.chatHistory,
      current_graph: request.currentGraph,
    }),
  });
}

function parseWireEvent(rawEvent: string): BackendWireEvent | undefined {
  const event = rawEvent.match(/^event:\s*(.+)$/m)?.[1];
  const dataLines = rawEvent.match(/^data:\s*(.+)$/gm)?.map(line => line.replace(/^data:\s*/, ''));
  if (!event || !dataLines?.length) return undefined;

  try {
    return { event, data: JSON.parse(dataLines.join('\n')) };
  } catch {
    return undefined;
  }
}

function toTravelEvent(event: BackendWireEvent): TravelChatStreamEvent | undefined {
  if (event.event === 'assistant.delta' && event.data && typeof event.data === 'object') {
    const delta = (event.data as Record<string, unknown>).delta;
    return typeof delta === 'string' ? { type: 'assistant.delta', text: delta } : undefined;
  }

  if (event.event === 'graph.updated' && event.data && typeof event.data === 'object') {
    return { type: 'graph.updated', graph: (event.data as Record<string, unknown>).graph };
  }

  if (event.event === 'status' && event.data && typeof event.data === 'object') {
    const message = (event.data as Record<string, unknown>).message;
    return typeof message === 'string' ? { type: 'status', message } : undefined;
  }

  if (event.event === 'stream.completed') return { type: 'done' };

  if (event.event === 'stream.error' && event.data && typeof event.data === 'object') {
    const message = (event.data as Record<string, unknown>).message;
    return { type: 'error', message: typeof message === 'string' ? message : 'Не удалось обработать запрос' };
  }

  return undefined;
}

export async function streamTravelChat(
  request: TravelChatRequest,
  onEvent: (event: TravelChatStreamEvent) => void,
): Promise<void> {
  const response = await openTravelChatStream(request);
  if (!response.ok || !response.body) throw new Error('Не удалось открыть поток ответа');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n');

    const messages = buffer.split('\n\n');
    buffer = messages.pop() ?? '';
    for (const rawEvent of messages) {
      const wireEvent = parseWireEvent(rawEvent);
      const event = wireEvent && toTravelEvent(wireEvent);
      if (event) onEvent(event);
    }

    if (done) break;
  }
}
