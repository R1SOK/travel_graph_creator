import { describe, expect, it } from 'vitest';
import type { BackendTransportOption, BackendTravelGraph } from './backendGraph';
import {
  currentIdea,
  destinations,
  editTripVibe,
  ideaPrompt,
  mapLinks,
  savedActivities,
  toggleActivity,
  vibeContext,
  vibeFlight,
  withIdea,
  type TripIdea,
} from './vibe';
import { curatedOffers } from './offerSelection';

const sea: TripIdea = {
  title: 'Отдохнуть у моря',
  scene: 'Книга на пляже',
  cities: ['Анталья'],
  pace: 'slow',
  landscape: 'sea',
  tradeoff: 'Одна база',
  activities: [{ city: 'Анталья', place: 'Пляж Коньяалты', title: 'Плавать', reason: 'Рядом' }],
};
const graph: BackendTravelGraph = {
  graphId: 'trip',
  schemaVersion: '1',
  nodes: [
    { type: 'city', id: 'm', name: 'Москва' },
    { type: 'city', id: 'a', name: 'Анталия' },
    { type: 'city', id: 'm2', name: 'Москва' },
  ],
  stages: [{ id: 's', fromCityNodeId: 'm', toCityNodeId: 'a', order: 0 }],
  edges: [],
  selections: {
    transport: [{ stageId: 's', edgeId: 'e', optionId: 'f' }],
    hotels: [{ cityNodeId: 'a', hotelNodeId: 'h' }],
  },
  extensions: { tripIntent: { title: 'Турция' }, planningDraft: { tripIntent: {} } },
};
const flight: BackendTransportOption = {
  id: 'f',
  price: { amount: 123, currency: 'RUB' },
  durationMin: 180,
  rank: 1,
  departureAt: '2027-01-02T10:00',
  arrivalAt: '2027-01-02T13:00',
  segments: [{ from: { label: 'm' }, to: { label: 'a' } }],
};

describe('vibe through the trip', () => {
  it('carries the chosen stops and instructions to the planner, excludes departure and return', () => {
    const prompt = ideaPrompt(sea, 'Без экскурсий');
    expect(prompt).toContain('Анталья');
    expect(prompt).toContain('Без экскурсий');
    expect(prompt).toContain('плавать');
    expect(destinations(graph).map((c) => c.id)).toEqual(['a']);
    expect(vibeContext(graph, [])).toContain('Хочу побывать здесь — Анталия');
  });

  it('keeps explicit saves and bookings after a mood edit but retires outdated suggestions', () => {
    const next = withIdea(graph, sea);
    const saved = toggleActivity(next, sea.activities[0]);
    expect(currentIdea(saved)).toEqual(sea);
    const edited = editTripVibe(saved, { summary: 'С детьми', stated: [], inferred: [], avoid: ['Группы'] });
    expect(currentIdea(edited)).toBeUndefined();
    expect(vibeContext(edited, [])).toContain('Группы');
    expect(savedActivities(edited)).toEqual(sea.activities);
    expect(edited.selections).toBe(graph.selections);
    expect(savedActivities(toggleActivity(edited, sea.activities[0]))).toEqual([]);
    const changed = { ...saved, nodes: graph.nodes.map((n) => (n.id === 'a' ? { ...n, name: 'Пермь' } : n)) };
    expect(savedActivities(changed)).toEqual([]);
    expect(currentIdea(changed)).toBeUndefined();
  });

  it('distinguishes a daytime direct flight from a transfer or an early departure', () => {
    const next = withIdea(graph, sea);
    expect(vibeFlight(next, 's', { ...flight, segments: [] })).toBeUndefined();
    expect(vibeFlight(next, 's', { ...flight, extensions: { selfTransfer: true } })).toBeUndefined();
    const early = { ...flight, departureAt: '2027-01-02T06:00' };
    expect(vibeFlight(next, 's', early)).toBeUndefined();
    expect(vibeFlight(withIdea(graph, { ...sea, pace: 'active' }), 's', early)).toBe('День для прогулок');
    const result = curatedOffers(
      {
        ...next,
        edges: [
          {
            id: 'e',
            fromNodeId: 'm',
            toNodeId: 'a',
            type: 'transport',
            stageId: 's',
            availability: 'available',
            mode: 'avia',
            options: [flight],
          },
        ],
      },
      's',
    );
    expect(result.labels['e:f']).toContain('Без раннего вылета');
  });

  it('encodes place names and only adds the hotel when requested', () => {
    const activity = { ...sea.activities[0], place: 'A & B #2' };
    const links = mapLinks(activity, 'C & D');
    expect(new URL(links.map).searchParams.get('text')).toBe('Анталья, A & B #2');
    expect(new URL(links.directions).searchParams.get('origin')).toBe('Анталья, C & D');
    expect(new URL(mapLinks(activity).directions).searchParams.has('origin')).toBe(false);
  });
});
