import { describe, expect, it } from 'vitest';

import type { BackendTravelGraph } from './backendGraph';
import { projectBackendGraph } from './graphAdapter';
import { mergeGraphNodes } from './graphState';

const graph: BackendTravelGraph = {
  schemaVersion: '1.0.0',
  graphId: 'graph-1',
  currency: 'RUB',
  nodes: [
    {
      id: 'city_samara',
      type: 'city',
      name: 'Самара',
      country: 'Россия',
      visit: { departOn: '2026-09-01', nights: 0 },
      extensions: { role: 'origin', required: true },
    },
    {
      id: 'city_kazan',
      type: 'city',
      name: 'Казань',
      country: 'Россия',
      visit: { arriveOn: '2026-09-01', departOn: '2026-09-03', nights: 2 },
      extensions: { role: 'destination', required: true },
    },
  ],
  stages: [
    {
      id: 'stage_samara_kazan',
      fromCityNodeId: 'city_samara',
      toCityNodeId: 'city_kazan',
      order: 0,
      departureDate: '2026-09-01',
      label: 'Самара — Казань',
      required: true,
      extensions: { transportIntents: [{ mode: 'railway', enabled: true }] },
    },
  ],
  edges: [],
  selections: { transport: [], hotels: [] },
};

describe('projectBackendGraph', () => {
  it('renders planning stages when provider offer edges are not loaded yet', () => {
    const projected = projectBackendGraph(graph);

    expect(projected.nodes).toHaveLength(2);
    expect(projected.nodes[0].data.title).toBe('Самара');
    expect(projected.edges).toHaveLength(1);
    expect(projected.edges[0]).toMatchObject({
      source: 'city_samara',
      target: 'city_kazan',
      data: { label: 'Самара — Казань', detail: '2026-09-01' },
    });
  });

  it('keeps dragged positions when the graph is synchronized again', () => {
    const projected = projectBackendGraph(graph);
    const moved = projected.nodes.map(node => node.id === 'city_samara'
      ? { ...node, position: { x: 777, y: 333 } }
      : node);

    const synchronized = mergeGraphNodes(moved, projectBackendGraph(graph).nodes);

    expect(synchronized).toHaveLength(2);
    expect(synchronized.find(node => node.id === 'city_samara')?.position).toEqual({ x: 777, y: 333 });
  });
});
