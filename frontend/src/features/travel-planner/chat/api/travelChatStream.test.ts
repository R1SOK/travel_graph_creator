import { describe, expect, it } from 'vitest';

import { parseTravelStreamEvent } from './travelChatStream';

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
