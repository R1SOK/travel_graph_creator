import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { tripProgress, visibleTripGraph } from './tripProgress';

const graph: BackendTravelGraph = {
  schemaVersion: '1.0.0', graphId: 'trip',
  nodes: [{ id: 'a', type: 'city', name: 'А' }, { id: 'b', type: 'city', name: 'Б' }, { id: 'c', type: 'city', name: 'В' }],
  stages: [{ id: 'first', fromCityNodeId: 'a', toCityNodeId: 'b', order: 1 }, { id: 'second', fromCityNodeId: 'b', toCityNodeId: 'c', order: 2 }],
  edges: [], selections: { transport: [], hotels: [] },
};

describe('progressive route', () => {
  it('reveals the next stage only after a choice', () => {
    expect(visibleTripGraph(graph).nodes.map(node => node.id)).toEqual(['a', 'b']);
    const next = { ...graph, selections: { ...graph.selections, transport: [{ stageId: 'first', edgeId: 'e', optionId: 'o' }] } };
    expect(visibleTripGraph(next).stages.map(stage => stage.id)).toEqual(['first', 'second']);
    expect(tripProgress(next).complete).toBe(false);
    expect(tripProgress({ ...next, selections: { ...next.selections, transport: [...next.selections.transport, { stageId: 'second', edgeId: 'e2', optionId: 'o2' }] } }).complete).toBe(true);
  });
});
