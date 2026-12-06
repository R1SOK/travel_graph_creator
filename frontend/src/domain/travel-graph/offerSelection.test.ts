import { expect, it } from 'vitest';
import { curatedOffers, moreOffers } from './offerSelection';
import type { BackendTravelGraph } from './backendGraph';

it('offers a small diverse set and loads similar flights without duplicates', () => {
  const options = [
    { id: 'cheap', price: 100, duration: 300, segments: 2 },
    { id: 'fast', price: 500, duration: 60, segments: 2 },
    { id: 'direct', price: 300, duration: 100, segments: 1 },
    { id: 'balanced', price: 150, duration: 100, segments: 2 },
    { id: 'similar', price: 170, duration: 110, segments: 2 },
    { id: 'other-direct', price: 350, duration: 120, segments: 1 },
  ].map((x, index) => ({ id: x.id, rank: index + 1, price: { amount: x.price, currency: 'RUB' }, durationMin: x.duration,
    departureAt: '', arrivalAt: '', segments: Array.from({ length: x.segments }, () => ({ from: { label: 'a' }, to: { label: 'b' } })) }));
  const graph: BackendTravelGraph = { schemaVersion: '1', graphId: 'g', nodes: [], stages: [], selections: { transport: [], hotels: [] }, edges: [{ id: 'flight', stageId: 's', type: 'transport', fromNodeId: 'a', toNodeId: 'b', mode: 'avia', availability: 'available', options }] };
  const result = curatedOffers(graph, 's');
  expect(result.visible.map(x => x.option.id)).toEqual(['cheap', 'fast', 'direct', 'balanced']);
  expect(result.labels['flight:direct']).toContain('Прямой');
  const more = moreOffers(graph, 's', { edgeId: 'flight', optionId: 'balanced' });
  expect(more).toContain('flight:similar');
  expect(more).not.toContain('flight:other-direct');
  expect(new Set(more).size).toBe(more.length);
});
