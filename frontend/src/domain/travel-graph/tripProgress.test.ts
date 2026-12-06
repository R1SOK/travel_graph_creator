import { describe, expect, it } from 'vitest';
import { hasRenderableRoute, type BackendTravelGraph } from './backendGraph';
import { tripProgress, visibleTripGraph } from './tripProgress';

const graph: BackendTravelGraph = {
  schemaVersion: '1.0.0', graphId: 'trip',
  nodes: [{ id: 'a', type: 'city', name: 'А' }, { id: 'b', type: 'city', name: 'Б' }, { id: 'c', type: 'city', name: 'В' }],
  stages: [{ id: 'first', fromCityNodeId: 'a', toCityNodeId: 'b', order: 1 }, { id: 'second', fromCityNodeId: 'b', toCityNodeId: 'c', order: 2 }],
  edges: [], selections: { transport: [], hotels: [] },
};

describe('progressive route', () => {
  it('keeps the conversation centered until there are enough places to draw', () => {
    expect(hasRenderableRoute(undefined)).toBe(false);
    expect(hasRenderableRoute({ ...graph, nodes: [], stages: [] })).toBe(false);
    expect(hasRenderableRoute({ ...graph, nodes: [graph.nodes[0]], stages: [] })).toBe(false);
    expect(hasRenderableRoute(graph)).toBe(true);
    const hotel = { id: 'h', type: 'hotel' as const, name: 'Отель', parentCityId: 'a', stay: { checkIn: '2027-01-01', checkOut: '2027-01-02', nights: 1, adults: 1 }, summary: {} };
    expect(hasRenderableRoute({ ...graph, nodes: [graph.nodes[0], hotel], stages: [] })).toBe(true);
  });
  it('shows the entire route before ticket choices', () => {
    expect(visibleTripGraph(graph).nodes.map(node => node.id)).toEqual(['a', 'b', 'c']);
    expect(visibleTripGraph({ ...graph, stages: [graph.stages[0]] }).nodes.map(node => node.id)).toEqual(['a', 'b', 'c']);
    const next = { ...graph, selections: { ...graph.selections, transport: [{ stageId: 'first', edgeId: 'e', optionId: 'o' }] } };
    expect(visibleTripGraph(next).stages.map(stage => stage.id)).toEqual(['first', 'second']);
    expect(tripProgress(next).complete).toBe(false);
    expect(tripProgress({ ...next, selections: { ...next.selections, transport: [...next.selections.transport, { stageId: 'second', edgeId: 'e2', optionId: 'o2' }] } }).complete).toBe(true);
  });
});
