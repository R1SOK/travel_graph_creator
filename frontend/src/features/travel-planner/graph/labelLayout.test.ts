import { describe, expect, it } from 'vitest';
import { centeredLabelOffsets, DEFAULT_LABEL_HEIGHT, layoutLabelLanes } from './labelLayout';

const edges = Array.from({ length: 6 }, (_, lane) => ({
  id: `offer-${lane}`, data: { outerRoute: { side: 'top' as const, lane } },
}));

describe('label lanes', () => {
  it('centers alternatives and leaves space for cards of different heights', () => {
    const alternatives = ['a', 'b', 'c'].map(id => ({ id, data: { labelGroup: 'stage' } }));
    const offsets = centeredLabelOffsets(alternatives, { a: 40, b: 80, c: 60 });
    expect(offsets.a - 20).toBe(-(offsets.c + 30));
    expect(offsets.b - 40 - (offsets.a + 20)).toBeGreaterThanOrEqual(16);
    expect(offsets.c - 30 - (offsets.b + 40)).toBeGreaterThanOrEqual(16);
  });
  it('separates six cards of different actual heights with readable gaps', () => {
    const heights = [30, 46, 64, 46, 80, 46];
    const measured = Object.fromEntries(edges.map((edge, index) => [edge.id, heights[index]]));
    const result = layoutLabelLanes([...edges].reverse(), measured);
    expect(result.distances['offer-0'] - heights[0] / 2).toBeGreaterThanOrEqual(20);
    for (let index = 1; index < edges.length; index++) {
      const nearerTop = result.distances[`offer-${index - 1}`] + heights[index - 1] / 2;
      const fartherBottom = result.distances[`offer-${index}`] - heights[index] / 2;
      expect(fartherBottom - nearerTop).toBeGreaterThanOrEqual(16);
    }
    expect(result.margins.top).toBeGreaterThan(result.distances['offer-5'] + heights[5] / 2);
  });
  it('reflows outer cards when confirmation or wrapping increases a card height', () => {
    const before = layoutLabelLanes(edges, {});
    const after = layoutLabelLanes(edges, { 'offer-2': DEFAULT_LABEL_HEIGHT + 30 });
    expect(after.distances['offer-0']).toBe(before.distances['offer-0']);
    expect(after.distances['offer-3'] - before.distances['offer-3']).toBe(30);
    expect(after.margins.top - before.margins.top).toBe(30);
  });
  it('packs top and bottom independently and ignores non-routed labels', () => {
    const labels = [...edges, { id: 'return', data: { outerRoute: { side: 'bottom' as const, lane: 0 } } }, { id: 'normal', data: {} }];
    const result = layoutLabelLanes(labels, { return: 60, normal: 1000 });
    expect(result.distances.return).toBe(50);
    expect(result.distances.normal).toBeUndefined();
    expect(result.margins.bottom).toBe(100);
  });
});
