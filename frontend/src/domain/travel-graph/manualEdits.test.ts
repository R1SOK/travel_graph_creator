import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { addCityConnection, manualEdits, reconcileConcurrentDecisions, reconcileManualEdits, releaseDeletedCitiesForRequest, removeCity, setCityConfirmed } from './manualEdits';
import { visibleTripGraph } from './tripProgress';

const graph: BackendTravelGraph = {
  schemaVersion: '1.0.0', graphId: 'trip',
  nodes: [
    { id: 'm', type: 'city', name: 'Москва', country: 'Россия', extensions: { role: 'origin' } },
    { id: 'p', type: 'city', name: 'Пхукет', country: 'Таиланд', visit: { departOn: '2027-01-20' } },
    { id: 'b', type: 'city', name: 'Бангкок', country: 'Таиланд' },
    { id: 'h', type: 'hotel', name: 'Отель', parentCityId: 'b', stay: { checkIn: '2027-01-12', checkOut: '2027-01-15', nights: 3, adults: 1 }, summary: {} },
  ],
  stages: [
    { id: 'mp', fromCityNodeId: 'm', toCityNodeId: 'p', order: 0, departureDate: '2027-01-12' },
    { id: 'mb', fromCityNodeId: 'm', toCityNodeId: 'b', order: 0, departureDate: '2027-01-12' },
  ],
  edges: [
    { id: 'ep', type: 'transport', stageId: 'mp', fromNodeId: 'm', toNodeId: 'p', mode: 'avia', availability: 'available', options: [{ id: 'op', rank: 1, price: { amount: 100, currency: 'RUB' }, durationMin: 120, departureAt: '2027-01-12T10:00:00+03:00', arrivalAt: '2027-01-12T12:00:00+03:00' }] },
    { id: 'eb', type: 'transport', stageId: 'mb', fromNodeId: 'm', toNodeId: 'b', mode: 'avia', availability: 'available', options: [] },
  ],
  selections: { transport: [{ stageId: 'mp', edgeId: 'ep', optionId: 'op' }], hotels: [{ cityNodeId: 'b', hotelNodeId: 'h' }] },
};

describe('manual city edits', () => {
  it('removes a branch and its hotels while retaining an unrelated selected ticket', () => {
    const next = removeCity(graph, 'b');
    expect(next.nodes.map(node => node.id)).toEqual(['m', 'p']);
    expect(next.stages.map(stage => stage.id)).toEqual(['mp']);
    expect(next.edges.map(edge => edge.id)).toEqual(['ep']);
    expect(next.selections.transport).toEqual(graph.selections.transport);
    expect(next.selections.hotels).toEqual([]);
    expect(manualEdits(next).deletedCities[0].name).toBe('Бангкок');
  });

  it('keeps a removed city out of a stale model response even if its ID changed', () => {
    const next = removeCity(graph, 'b');
    const stale = { ...graph, nodes: graph.nodes.map(node => node.id === 'b' && node.type === 'city' ? { ...node, id: 'new-b' } : node), stages: graph.stages.map(stage => stage.id === 'mb' ? { ...stage, toCityNodeId: 'new-b' } : stage) };
    const merged = reconcileManualEdits(stale, next);
    expect(merged.nodes.some(node => node.type === 'city' && node.name === 'Бангкок')).toBe(false);
    expect(merged.stages.some(stage => stage.toCityNodeId === 'new-b')).toBe(false);
    expect(merged.selections.transport).toEqual(graph.selections.transport);
  });

  it('reconnects a linear route when its intermediate city is removed', () => {
    const chain = { ...graph, stages: [graph.stages[0], { id: 'pb', fromCityNodeId: 'p', toCityNodeId: 'b', order: 1, departureDate: '2027-01-20' }], edges: [graph.edges[0]], selections: { transport: [], hotels: [] } };
    const result = removeCity(chain, 'p');
    expect(result.stages).toHaveLength(1);
    expect(result.stages[0]).toMatchObject({ fromCityNodeId: 'm', toCityNodeId: 'b', departureDate: '2027-01-12' });
    expect(result.edges).toEqual([]);
  });

  it('keeps a drawn return leg in later model responses and makes it visible', () => {
    const next = addCityConnection(graph, 'p', 'm');
    const leg = next.stages.find(stage => stage.fromCityNodeId === 'p' && stage.toCityNodeId === 'm');
    expect(leg).toMatchObject({ departureDate: '2027-01-20' });
    expect(addCityConnection(next, 'p', 'm')).toBe(next);
    expect(visibleTripGraph(next).stages.some(stage => stage.id === leg?.id)).toBe(true);
    expect(reconcileManualEdits(graph, next).stages.some(stage => stage.id === leg?.id)).toBe(true);
  });

  it('preserves a manually confirmed city if the model omits it', () => {
    const current = setCityConfirmed(graph, 'b', true);
    const incoming = { ...graph, nodes: graph.nodes.filter(node => node.id !== 'b' && node.id !== 'h'), stages: [graph.stages[0]], edges: [graph.edges[0]], selections: { ...graph.selections, hotels: [] } };
    const restored = reconcileManualEdits(incoming, current);
    expect(restored.nodes.some(node => node.id === 'b')).toBe(true);
    expect(restored.stages.some(stage => stage.id === 'mb')).toBe(true);
    expect(visibleTripGraph(restored).nodes.some(node => node.id === 'b')).toBe(true);
    const unconfirmed = setCityConfirmed(current, 'b', false);
    expect(reconcileManualEdits(incoming, unconfirmed).nodes.some(node => node.id === 'b')).toBe(false);
  });

  it('removes associated search metadata with a deleted city', () => {
    const result = removeCity({ ...graph, extensions: {
      hotelSearchPages: { b: { page: 2, hasMore: true }, p: { page: 1, hasMore: false } },
      visibleTransportOptions: { mb: ['eb:option'], mp: ['ep:op'] },
      rejectedTransportOptions: [{ stageId: 'mb', edgeId: 'eb', optionId: 'option' }],
      aviasalesPrices: { mb: { origin: 'MOW', destination: 'BKK', offers: [] }, mp: { origin: 'MOW', destination: 'HKT', offers: [] } },
    } }, 'b');
    expect(Object.keys(result.extensions?.hotelSearchPages ?? {})).toEqual(['p']);
    expect(Object.keys(result.extensions?.visibleTransportOptions ?? {})).toEqual(['mp']);
    expect(Object.keys(result.extensions?.aviasalesPrices ?? {})).toEqual(['mp']);
    expect(result.extensions?.rejectedTransportOptions).toEqual([]);
  });

  it('preserves a ticket decision made after the model request started', () => {
    const before = { ...graph, selections: { ...graph.selections, transport: [] } };
    const result = reconcileConcurrentDecisions(before, graph, before);
    expect(result.selections.transport).toEqual(graph.selections.transport);
    expect(result.edges.some(edge => edge.id === 'ep')).toBe(true);
  });

  it('allows an explicit later request to restore a removed city', () => {
    const deleted = removeCity(graph, 'b');
    expect(manualEdits(releaseDeletedCitiesForRequest(deleted, 'Добавь Бангкок обратно')).deletedCities).toHaveLength(0);
    expect(manualEdits(releaseDeletedCitiesForRequest(deleted, 'Не добавляй Бангкок')).deletedCities).toHaveLength(1);
  });
});

it('deletes only the addressed visit and retains the other visit and its choices after a stale response', () => {
  const bangkok = graph.nodes.find(node => node.id === 'b')!;
  const repeated: BackendTravelGraph = {
    ...graph,
    nodes: [...graph.nodes, { ...bangkok, id: 'later-b' }],
    stages: [...graph.stages, { ...graph.stages[0], id: 'later', toCityNodeId: 'later-b', order: 2 }],
    edges: [...graph.edges, { ...graph.edges[0], id: 'later-edge', stageId: 'later', toNodeId: 'later-b' }],
    selections: { ...graph.selections, transport: [...graph.selections.transport, { stageId: 'later', edgeId: 'later-edge', optionId: 'op' }] },
  };
  const edited = removeCity(repeated, 'b');
  for (const result of [edited, reconcileManualEdits(repeated, edited)]) {
    expect(result.nodes.map(node => node.id)).toEqual(['m', 'p', 'later-b']);
    expect(result.stages.map(stage => stage.id)).toEqual(['mp', 'later']);
    expect(result.selections.transport).toEqual(repeated.selections.transport);
  }
  expect(manualEdits(removeCity(edited, 'later-b')).deletedCities.map(city => city.id)).toEqual(['b', 'later-b']);
});
