import { describe, expect, it } from 'vitest';
import { hasRenderableRoute } from '@/domain/travel-graph/backendGraph';
import { currentIdea, destinations } from '@/domain/travel-graph/vibe';
import { projectBackendGraph } from '@/domain/travel-graph/graphAdapter';
import { examples } from './examples';
import { preparedTrip, preparedTripMessage } from './preparedTrips';

describe('prepared travel ideas', () => {
  it('contains 20 distinct, usable itineraries with places in each destination', () => {
    expect(examples).toHaveLength(20);
    expect(new Set(examples.map((idea) => idea.id)).size).toBe(20);
    for (const idea of examples) {
      expect(idea.activities.length).toBeGreaterThanOrEqual(3);
      for (const city of idea.cities) expect(idea.activities.some((activity) => activity.city === city)).toBe(true);
      expect(idea.image).toMatch(/^\/travel-images\//);
    }
  });

  it('opens each complete route without fabricating provider offers or dates', () => {
    for (const idea of examples) {
      const graph = preparedTrip(idea);
      expect(hasRenderableRoute(graph)).toBe(true);
      expect(destinations(graph).map((city) => city.name)).toEqual(idea.cities);
      expect(currentIdea(graph)?.title).toBe(idea.title);
      expect(graph.nodes[0]).toMatchObject({ name: 'Москва', extensions: { role: 'origin' } });
      expect(graph.stages[graph.stages.length - 1]?.toCityNodeId).toBe(graph.nodes[0].id);
      expect(graph.edges).toEqual([]);
      expect(graph.selections).toEqual({ hotels: [], transport: [] });
      expect(graph.stages.every((stage) => stage.departureDate == null)).toBe(true);
      expect(projectBackendGraph(graph).nodes.length).toBe(graph.nodes.length);
      expect(projectBackendGraph(graph).edges.length).toBe(graph.stages.length);
      expect(preparedTripMessage(idea)).toContain('даты поездки');
    }
  });

  it('returns an independent copy when the same idea is chosen again', () => {
    const first = preparedTrip(examples[0]);
    first.nodes[0].name = 'Изменённый город';
    first.stages.pop();
    const second = preparedTrip(examples[0]);
    expect(second.graphId).not.toBe(first.graphId);
    expect(second.nodes[0].name).toBe('Москва');
    expect(second.stages).toHaveLength(2);
  });
});
