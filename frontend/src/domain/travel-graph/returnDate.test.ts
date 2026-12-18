import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { inferReturnDate } from './returnDate';
const graph: BackendTravelGraph = { schemaVersion: '1.0.0', graphId: 'trip', nodes: [
  { id: 'a', type: 'city', name: 'Москва' }, { id: 'b', type: 'city', name: 'Казань', visit: { nights: 3 } },
], stages: [
  { id: 'out', fromCityNodeId: 'a', toCityNodeId: 'b', order: 0, departureDate: '2027-01-30' },
  { id: 'back', fromCityNodeId: 'b', toCityNodeId: 'a', order: 1 },
], edges: [], selections: { transport: [], hotels: [] } };
describe('return date inference', () => {
  it('calculates the return and stay dates across a month boundary', () => {
    const result = inferReturnDate(graph);
    expect(result.stages[1].departureDate).toBe('2027-02-02');
    expect(result.nodes[1].type === 'city' && result.nodes[1].visit).toMatchObject({ arriveOn: '2027-01-30', departOn: '2027-02-02', nights: 3 });
  });
  it('does not replace an explicitly chosen return date', () => {
    const explicit = { ...graph, stages: [graph.stages[0], { ...graph.stages[1], departureDate: '2027-02-05' }] };
    expect(inferReturnDate(explicit)).toBe(explicit);
  });
  it('uses the selected ticket arrival day when the flight arrives after midnight', () => {
    const prepared = inferReturnDate(graph);
    const selected: BackendTravelGraph = { ...prepared, edges: [{ id: 'e', type: 'transport', stageId: 'out', fromNodeId: 'a', toNodeId: 'b', mode: 'avia', availability: 'available', options: [{ id: 'o', rank: 1, price: null, durationMin: 120, departureAt: '2027-01-30T23:00:00+03:00', arrivalAt: '2027-01-31T02:00:00+03:00' }] }], selections: { ...prepared.selections, transport: [{ stageId: 'out', edgeId: 'e', optionId: 'o' }] } };
    expect(inferReturnDate(selected).stages[1].departureDate).toBe('2027-02-03');
  });
});
