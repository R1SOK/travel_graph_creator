import { describe, expect, it, vi } from 'vitest';

import { parseTravelStreamEvent, streamTravelChat } from './travelChatStream';

describe('parseTravelStreamEvent', () => {
  it('parses backend assistant deltas without renaming fields', () => {
    const event = parseTravelStreamEvent([
      'event: assistant.delta',
      'data: {"stream_id":"stream-1","delta":"Готово"}',
    ].join('\n'));

    expect(event).toEqual({ type: 'assistant.delta', stream_id: 'stream-1', delta: 'Готово' });
  });

  it('parses a full graph replacement event', () => {
    const event = parseTravelStreamEvent([
      'event: graph.updated',
      'data: {"stream_id":"stream-1","mode":"replace","graph":{"graphId":"graph-1"}}',
    ].join('\n'));

    expect(event).toMatchObject({
      type: 'graph.updated',
      mode: 'replace',
      graph: { graphId: 'graph-1' },
    });
  });

  it('ignores heartbeat comments and unknown events', () => {
    expect(parseTravelStreamEvent(': ping')).toBeUndefined();
    expect(parseTravelStreamEvent('event: future.event\ndata: {}')).toBeUndefined();
  });
});

it('aborts an in-flight request when leaving the conversation', async () => {
  const controller = new AbortController();
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  })));
  try {
    const request = streamTravelChat({ chat_history: [], current_graph: {} }, () => {}, controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal: controller.signal }));
  } finally {
    vi.unstubAllGlobals();
  }
});
