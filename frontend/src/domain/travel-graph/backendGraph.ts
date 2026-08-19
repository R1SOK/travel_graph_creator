import type { TravelGraphPatch, TravelSelections } from './types';

type BackendGraphInput = {
  hotelBudgetMax?: number;
  nodePositions: Record<string, { x: number; y: number }>;
  selections: TravelSelections;
};

export type BackendTravelGraph = {
  schemaVersion: 'travel-graph/0.1';
  intent: {
    departureWindow: { from: string; to: string };
    destinationScope: { country: string; flexible: boolean };
    origin: { city: string; code: string };
    party: { adults: number };
  };
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
  selections: TravelSelections;
  ui: { nodePositions: Record<string, { x: number; y: number }> };
  preferences?: { hotelBudgetMax: number };
};

export function createBackendTravelGraph({ hotelBudgetMax, nodePositions, selections }: BackendGraphInput): BackendTravelGraph {
  return {
    schemaVersion: 'travel-graph/0.1',
    intent: {
      departureWindow: { from: '2026-09-01', to: '2026-09-07' },
      destinationScope: { country: 'Thailand', flexible: true },
      origin: { city: 'Самара', code: 'KUF' },
      party: { adults: 1 },
    },
    nodes: [
      { id: 'samara', type: 'location', kind: 'city', name: 'Самара', code: 'KUF' },
      { id: 'moscow', type: 'location', kind: 'city', name: 'Москва' },
      { id: 'svo', type: 'location', kind: 'airport', name: 'Шереметьево', code: 'SVO' },
      { id: 'bangkok', type: 'location', kind: 'city', name: 'Бангкок', code: 'BKK' },
      { id: 'phuket', type: 'location', kind: 'city', name: 'Пхукет', code: 'HKT' },
      { id: 'hotel', type: 'accommodation', parentCityId: 'phuket' },
      { id: 'return', type: 'location', kind: 'city', name: 'Самара', code: 'KUF' },
    ],
    edges: [
      { id: 'e-samara-moscow', type: 'transport', source: 'samara', target: 'moscow' },
      { id: 'e-moscow-svo', type: 'transport', source: 'moscow', target: 'svo' },
      { id: 'e-svo-bangkok', type: 'transport', source: 'svo', target: 'bangkok', mode: 'avia' },
      { id: 'e-svo-phuket', type: 'transport', source: 'svo', target: 'phuket', mode: 'avia' },
    ],
    selections,
    ui: { nodePositions },
    ...(hotelBudgetMax ? { preferences: { hotelBudgetMax } } : {}),
  };
}

export function extractTravelGraphPatch(graph: unknown): TravelGraphPatch | undefined {
  if (!graph || typeof graph !== 'object') return undefined;

  const value = graph as Record<string, unknown>;
  const selections = value.selections;
  const preferences = value.preferences;
  const patch: TravelGraphPatch = {};

  if (selections && typeof selections === 'object') {
    const routeId = (selections as Record<string, unknown>).routeId;
    if (routeId === 'bangkok-phuket' || routeId === 'phuket-only') patch.selectedRoute = routeId;
  }

  if (preferences && typeof preferences === 'object') {
    const hotelBudgetMax = (preferences as Record<string, unknown>).hotelBudgetMax;
    if (typeof hotelBudgetMax === 'number') patch.hotelBudgetMax = hotelBudgetMax;
  }

  return Object.keys(patch).length ? patch : undefined;
}
