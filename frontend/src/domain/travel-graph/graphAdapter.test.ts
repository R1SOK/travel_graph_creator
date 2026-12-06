import { describe, expect, it } from 'vitest';

import type { BackendTravelGraph } from './backendGraph';
import { projectBackendGraph, projectGraphWithOfferPreview } from './graphAdapter';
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
      data: { label: 'Самара — Казань', from: 'Самара', to: 'Казань', detail: '2026-09-01' },
    });
  });

  it('explains that a date is required before searching a stage', () => {
    const projected = projectBackendGraph({ ...graph, stages: [{ ...graph.stages[0], departureDate: null }] });
    expect(projected.edges[0].data?.connectionSummary).toBe('Укажите дату поездки в чате');
  });

  it('marks a destination confirmed only while an incoming stage is confirmed', () => {
    const choice = { stageId: graph.stages[0].id, edgeId: 'ticket', optionId: 'one' };
    const withSelection = { ...graph, selections: { hotels: [], transport: [choice] } };
    const selected = projectBackendGraph(withSelection);
    expect(selected.nodes.find(node => node.id === 'city_kazan')?.data.status).toBe('selected');
    expect(selected.nodes.find(node => node.id === 'city_samara')?.data.status).toBe('candidate');
    expect(projectBackendGraph(graph).nodes.find(node => node.id === 'city_kazan')?.data.status).toBe('candidate');
    const returned = projectBackendGraph({ ...withSelection, stages: [...graph.stages, {
      id: 'return', fromCityNodeId: 'city_kazan', toCityNodeId: 'city_samara', order: 1,
    }], selections: { hotels: [], transport: [choice, { stageId: 'return', edgeId: 'return-ticket', optionId: 'back' }] } });
    expect(returned.nodes.find(node => node.id === 'city_samara')?.data.status).toBe('selected');
  });

  it('connects hotels vertically and movement horizontally', () => {
    const hotel = { id: 'hotel', type: 'hotel' as const, parentCityId: 'city_kazan', name: 'Отель',
      stay: { checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, adults: 1 }, summary: {} };
    const projected = projectBackendGraph({ ...graph, nodes: [...graph.nodes, hotel] });
    expect(projected.edges.find(edge => edge.target === 'hotel')).toMatchObject({ sourceHandle: 'source-bottom', targetHandle: 'target-top' });
    expect(projected.edges.find(edge => edge.id.startsWith('stage-'))).toMatchObject({ sourceHandle: 'source-right', targetHandle: 'target-left' });
  });

  it('spreads hotel alternatives side by side below their city', () => {
    const hotels = ['a', 'b', 'c'].map(id => ({ id, type: 'hotel' as const, parentCityId: 'city_kazan', name: id,
      stay: { checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, adults: 1 }, summary: {} }));
    const projected = projectBackendGraph({ ...graph, nodes: [...graph.nodes, ...hotels] });
    const positions = projected.nodes.filter(node => node.data.kind === 'hotel').map(node => node.position);
    expect(positions.map(position => position.x)).toEqual([positions[0].x, positions[0].x + 220, positions[0].x + 440]);
    expect(new Set(positions.map(position => position.y)).size).toBe(1);
    expect(positions[0].y).toBeGreaterThan(projected.nodes.find(node => node.id === 'city_kazan')!.position.y);
    const cities = projected.nodes.filter(node => node.data.kind === 'city' || node.data.kind === 'origin');
    expect(cities[1].position.x - cities[0].position.x).toBe(440);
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

  it('preserves React Flow measurements and selection when updating node data', () => {
    const projected = projectBackendGraph(graph);
    const current = projected.nodes.map(node => ({ ...node, measured: { width: 158, height: 170 }, selected: true }));
    const merged = mergeGraphNodes(current, projectBackendGraph(graph).nodes, new Set());
    expect(merged[0].measured).toEqual({ width: 158, height: 170 });
    expect(merged[0].selected).toBe(true);
  });
});

describe('previewing an offer', () => {
  const options = Array.from({ length: 6 }, (_, index) => ({
    id: `option-${index}`, rank: index + 1, price: { amount: 1000 + index * 100, currency: 'RUB' },
    durationMin: 120 + index * 10, departureAt: '2026-09-01T10:00:00+03:00', arrivalAt: '2026-09-01T12:00:00+03:00',
  }));
  const edge = { id: 'rail', type: 'transport' as const, stageId: 'stage_samara_kazan', fromNodeId: 'city_samara', toNodeId: 'city_kazan', mode: 'railway', availability: 'available' as const, options };

  it('temporarily displays a hidden offer while preserving the original graph and visible branches', () => {
    const source = { ...graph, edges: [edge] };
    const base = projectBackendGraph(source);
    const hidden = { stageId: edge.stageId, edgeId: edge.id, optionId: 'option-5' };
    expect(base.edges).toHaveLength(1);
    expect(base.edges[0].data?.options?.find(option => option.id === hidden.optionId)?.displayedOnGraph).toBe(false);

    const preview = projectGraphWithOfferPreview(source, hidden);
    expect(preview.edges).toHaveLength(base.edges.length + 1);
    expect(preview.edges[0]).toEqual(base.edges[0]);
    expect(preview.edges[preview.edges.length - 1]?.data).toMatchObject({ choice: hidden, isPreview: true });
    expect(preview.nodes).toEqual(base.nodes);
    expect(source.extensions?.visibleTransportOptions).toBeUndefined();
    expect(projectGraphWithOfferPreview(source)).toEqual(base);
  });

  it('previews every segment and transfer node of a hidden connecting ticket', () => {
    const flightOptions = options.map(option => ({ ...option, segments: [
      { from: { label: 'Самара (KUF)' }, to: { label: 'Москва (SVO)' }, departureAt: option.departureAt, arrivalAt: '2026-09-01T11:00:00+03:00' },
      { from: { label: 'Москва (SVO)' }, to: { label: 'Казань (KZN)' }, departureAt: '2026-09-01T12:00:00+03:00', arrivalAt: option.arrivalAt },
    ] }));
    const flight = { ...edge, id: 'flight', mode: 'avia', options: flightOptions };
    const source = { ...graph, edges: [flight] };
    const base = projectBackendGraph(source);
    const choice = { stageId: edge.stageId, edgeId: flight.id, optionId: 'option-5' };
    const preview = projectGraphWithOfferPreview(source, choice);
    expect(preview.edges.filter(item => item.data?.isPreview)).toHaveLength(2);
    expect(preview.nodes.filter(item => item.data.isPreview)).toHaveLength(1);
    expect(preview.edges.slice(0, base.edges.length)).toEqual(base.edges);
    expect(preview.nodes.slice(0, base.nodes.length)).toEqual(base.nodes);
  });
});

describe('round-trip routing', () => {
  const returnStage = {
    id: 'stage_return', fromCityNodeId: 'city_kazan', toCityNodeId: 'city_samara',
    order: 1, label: 'Казань — Самара', required: true,
  };

  it('puts outbound and return stages on opposite exterior arcs', () => {
    const projected = projectBackendGraph({ ...graph, stages: [...graph.stages, returnStage] });
    expect(projected.edges[0]).toMatchObject({
      sourceHandle: 'source-right', targetHandle: 'target-left',
      data: { outerRoute: { side: 'top', lane: 0 } },
    });
    expect(projected.edges[1]).toMatchObject({
      sourceHandle: 'source-left', targetHandle: 'target-right',
      data: { outerRoute: { side: 'bottom', lane: 0 } },
    });
  });

  it('also routes provider offers and gives each option a separate label lane', () => {
    const projected = projectBackendGraph({
      ...graph, stages: [...graph.stages, returnStage],
      edges: [0, 1, 2].map(index => ({
        id: `offer-${index}`, type: 'transport' as const, stageId: returnStage.id,
        fromNodeId: 'city_kazan', toNodeId: 'city_samara', mode: 'avia',
        availability: 'available' as const, options: [],
      })),
    });
    const returns = projected.edges.filter(edge => edge.source === 'city_kazan');
    expect(returns.map(edge => edge.data?.outerRoute?.lane)).toEqual([0, 1, 2]);
    expect(returns.every(edge => edge.sourceHandle === 'source-left' && edge.targetHandle === 'target-right')).toBe(true);
    expect(projected.edges.find(edge => edge.source === 'city_samara')?.data?.outerRoute?.side).toBe('top');
  });

  it('keeps intermediate legs straight and closes a multi-city tour outside the nodes', () => {
    const thirdCity = { ...graph.nodes[1], id: 'city_third', name: 'Третий город' };
    const projected = projectBackendGraph({
      ...graph, nodes: [...graph.nodes, thirdCity], stages: [
        ...graph.stages,
        { ...returnStage, id: 'stage_next', toCityNodeId: 'city_third' },
        { ...returnStage, id: 'stage_home', fromCityNodeId: 'city_third', order: 2 },
      ],
    });
    expect(projected.edges[0].data?.outerRoute).toBeUndefined();
    expect(projected.edges[1].data?.outerRoute).toBeUndefined();
    expect(projected.edges[2].data?.outerRoute?.side).toBe('bottom');
  });

  it('leaves a one-way route on the existing side handles', () => {
    const projected = projectBackendGraph(graph);
    expect(projected.edges[0].sourceHandle).toBe('source-right');
    expect(projected.edges[0].targetHandle).toBe('target-left');
    expect(projected.edges[0].data?.outerRoute).toBeUndefined();
  });
});

describe('connecting flights', () => {
  const offer = {
    id: 'connecting-ticket', rank: 1, price: { amount: 100000, currency: 'RUB' },
    durationMin: 1080, departureAt: '2026-12-01T10:00:00+03:00', arrivalAt: '2026-12-01T20:00:00-05:00',
    segments: [
      { from: { label: 'Москва (VKO)' }, to: { label: 'Стамбул — Новый (IST)' }, departureAt: '2026-12-01T10:00:00+03:00', arrivalAt: '2026-12-01T14:00:00+03:00', number: 'TK-1', durationMin: 240 },
      { from: { label: 'Стамбул — Новый (IST)' }, to: { label: 'Нью-Йорк (JFK)' }, departureAt: '2026-12-01T16:00:00+03:00', arrivalAt: '2026-12-01T20:00:00-05:00', number: 'TK-2', durationMin: 720 },
    ],
  };
  const edge = { id: 'flight', type: 'transport' as const, stageId: graph.stages[0].id,
    fromNodeId: graph.nodes[0].id, toNodeId: graph.nodes[1].id,
    mode: 'avia', availability: 'available' as const, options: [offer] };

  it('shows the airport between two flight segments and keeps the ticket total in details', () => {
    const projected = projectBackendGraph({ ...graph, edges: [edge] });
    const airport = projected.nodes.find(node => node.data.kind === 'airport');
    expect(airport?.data).toMatchObject({ title: 'Стамбул — Новый (IST)', duration: 'Ожидание 2 ч' });
    expect(projected.edges).toHaveLength(2);
    expect(projected.edges[0].target).toBe(airport?.id);
    expect(projected.edges[1].source).toBe(airport?.id);
    expect(projected.edges[0].data?.price).toContain('за билет');
    expect(projected.edges[1].data?.price).toBeUndefined();
    expect(projected.edges[0].data?.options?.[0]).toMatchObject({
      connectionSummary: '1 пересадка', displayedOnGraph: true,
      connections: [{ waitMinutes: 120 }],
    });
  });

  it('reserves separate centered lanes for direct and connecting alternatives', () => {
    const direct = { ...offer, id: 'direct', rank: 1, segments: [offer.segments[0]] };
    const connecting = { ...offer, id: 'connecting', rank: 2 };
    const projected = projectBackendGraph({ ...graph, edges: [{ ...edge, options: [direct, connecting] }] });
    const directEdge = projected.edges.find(item => item.data?.choice?.optionId === 'direct')!;
    const airport = projected.nodes.find(node => node.data.kind === 'airport')!;
    expect(directEdge.data?.label).not.toContain('Вариант');
    expect(directEdge.data?.labelOffset).toBe(-105);
    expect(airport.position.y).toBe(185);
  });

  it('hides alternatives and keeps all hops of the selected itinerary', () => {
    const cheap = { ...offer, id: 'direct', rank: 1, segments: [offer.segments[0]] };
    const selected = { ...offer, rank: 2 };
    const projected = projectBackendGraph({ ...graph, edges: [{ ...edge, options: [cheap, selected] }],
      selections: { hotels: [], transport: [{ stageId: edge.stageId, edgeId: edge.id, optionId: selected.id }] } });
    expect(projected.nodes.filter(node => node.data.kind === 'airport')).toHaveLength(1);
    expect(projected.edges).toHaveLength(2);
    expect(projected.edges.filter(edge => edge.data?.choice?.optionId === selected.id).every(edge => edge.data?.status === 'selected')).toBe(true);
    expect(projected.edges.some(edge => edge.data?.choice?.optionId === cheap.id)).toBe(false);
    expect(projected.edges[0].data).toMatchObject({ from: 'Москва (VKO)', to: 'Стамбул — Новый (IST)' });
    expect(projected.edges[1].data).toMatchObject({ from: 'Стамбул — Новый (IST)', to: 'Нью-Йорк (JFK)' });
    const reset = projectBackendGraph({ ...graph, edges: [{ ...edge, options: [cheap, selected] }] });
    expect(reset.edges).toHaveLength(3);
  });

  it('does not fabricate an airport when detailed segments are missing', () => {
    const projected = projectBackendGraph({ ...graph, edges: [{ ...edge, options: [{
      ...offer, segments: [offer.segments[0]], extensions: { segmentDetailsAvailable: false },
    }] }] });
    expect(projected.nodes.filter(node => node.data.kind === 'airport')).toHaveLength(0);
    expect(projected.edges[0].data?.connectionSummary).toBe('Пересадки не уточнены');
  });
});

it('makes room for new transfer airports while retaining explicitly dragged cities', () => {
  const initial = projectBackendGraph(graph).nodes;
  const expanded = initial.map(node => node.id === 'city_kazan' ? { ...node, position: { x: 640, y: 80 } } : node);
  const automaticallyLaidOut = mergeGraphNodes(initial, expanded, new Set());
  expect(automaticallyLaidOut.find(node => node.id === 'city_kazan')?.position.x).toBe(640);
  const pinned = mergeGraphNodes(initial, expanded, new Set(['city_kazan']));
  expect(pinned.find(node => node.id === 'city_kazan')?.position).toEqual(initial.find(node => node.id === 'city_kazan')?.position);
});

it('keeps only the selected offer visible and restores the others after reset', () => {
  const options = [0, 1, 2].map(index => ({
    id: `ticket-${index}`, rank: index + 1, price: { amount: 1000 + index * 100, currency: 'RUB' },
    durationMin: 60, departureAt: '2026-12-01T10:00:00+03:00', arrivalAt: '2026-12-01T11:00:00+03:00',
  }));
  const source = { ...graph, edges: [{
    id: 'flights', stageId: graph.stages[0].id, type: 'transport' as const,
    fromNodeId: graph.nodes[0].id, toNodeId: graph.nodes[1].id,
    mode: 'avia', availability: 'available' as const, options,
  }], selections: { hotels: [], transport: [{ stageId: graph.stages[0].id, edgeId: 'flights', optionId: 'ticket-1' }] } };
  const projected = projectBackendGraph(source);
  expect(projected.edges).toHaveLength(1);
  expect(projected.edges[0].data?.choice?.optionId).toBe('ticket-1');
  expect(projected.edges[0].data?.status).toBe('selected');
  const fading = projectBackendGraph(source, source.stages[0].id);
  expect(fading.edges).toHaveLength(3);
  expect(fading.edges.filter(edge => edge.data?.exiting).map(edge => edge.data?.choice?.optionId)).toEqual(['ticket-0', 'ticket-2']);
  expect(fading.edges.find(edge => edge.data?.choice?.optionId === 'ticket-1')?.data).toMatchObject({ status: 'selected', exiting: false });
  const reset = projectBackendGraph({ ...source, selections: { hotels: [], transport: [] } });
  expect(reset.edges.map(edge => edge.data?.choice?.optionId)).toEqual(['ticket-0', 'ticket-1', 'ticket-2']);
});
