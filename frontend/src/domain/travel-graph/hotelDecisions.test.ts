import { expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { setHotelChoice } from './hotelDecisions';
import { projectBackendGraph } from './graphAdapter';

it('saves one hotel per city and restores alternatives when selection is removed', () => {
  const hotel = (id: string) => ({ id, type: 'hotel' as const, parentCityId: 'city', name: id,
    stay: { checkIn: '2026-12-10', checkOut: '2026-12-12', nights: 2, adults: 1 }, summary: {} });
  const graph: BackendTravelGraph = { schemaVersion: '1.0.0', graphId: 'g', nodes: [{ id: 'city', type: 'city', name: 'Казань' }, hotel('a'), hotel('b')], stages: [], edges: [], selections: { transport: [], hotels: [] } };
  const choice = { cityNodeId: 'city', hotelNodeId: 'a' };
  const selected = setHotelChoice(graph, choice, true);
  expect(selected.selections.hotels).toEqual([choice]);
  expect(setHotelChoice(selected, { cityNodeId: 'city', hotelNodeId: 'b' }, false)).toBe(selected);
  expect(projectBackendGraph(selected).nodes.filter(node => node.data.kind === 'hotel').map(node => node.id)).toEqual(['a']);
  const restored = setHotelChoice(selected, choice, false);
  expect(restored.selections.hotels).toEqual([]);
  expect(projectBackendGraph(restored).nodes.filter(node => node.data.kind === 'hotel')).toHaveLength(2);
  expect(setHotelChoice(graph, { cityNodeId: 'city', hotelNodeId: 'missing' }, true)).toBe(graph);
});
