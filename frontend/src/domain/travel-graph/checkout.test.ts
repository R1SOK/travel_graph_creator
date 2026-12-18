import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { checkoutItems, checkoutLinks, totals, tutuUrl } from './checkout';

function trip(): BackendTravelGraph {
  const stages = [{ id: 'to', order: 1, fromCityNodeId: 'a', toCityNodeId: 'b' },
    { id: 'back', order: 2, fromCityNodeId: 'b', toCityNodeId: 'a' }];
  return {
    schemaVersion: '1', graphId: 'q', tripContext: { adults: 2 },
    nodes: [{ id: 'a', type: 'city', name: 'A' }, { id: 'b', type: 'city', name: 'B', visit: { nights: 3 } },
      { id: 'h', type: 'hotel', name: 'H', parentCityId: 'b', stay: { checkIn: '2027-01-03', checkOut: '2027-01-06', nights: 3, adults: 2 },
        summary: { bestOffer: { price: { amount: 300, currency: 'EUR', basis: 'stay_total' } } } }],
    stages: [...stages].reverse(),
    edges: stages.map((s, i) => ({ id: 'e' + i, type: 'transport', fromNodeId: s.fromCityNodeId, toNodeId: s.toCityNodeId,
      stageId: s.id, mode: i ? 'railway' : 'avia', availability: 'available', searchContext: { adults: 2 },
      options: [{ id: 'o', rank: 1, durationMin: 100, departureAt: '', arrivalAt: '',
        price: { amount: 125.1, currency: 'RUB', basis: 'search_total' },
        booking: { kind: 'search_redirect', primaryUrl: 'https://tutu.ru/search' } }] })),
    selections: { transport: [{ stageId: 'back', edgeId: 'e1', optionId: 'o' }, { stageId: 'to', edgeId: 'e0', optionId: 'o' }],
      hotels: [{ cityNodeId: 'b', hotelNodeId: 'h' }] },
  };
}

describe('checkout', () => {
  it('orders stays along the route, separates currencies and excludes legacy per-seat prices', () => {
    const graph = trip();
    const rows = checkoutItems(graph);
    expect(rows.map(r => r.title)).toEqual(['A → B', 'H', 'B → A']);
    expect(totals(rows)).toEqual([{ amount: 125.1, currency: 'RUB' }, { amount: 300, currency: 'EUR' }]);
    graph.edges[1].options[0].extensions = { partyPriceFrom: { currency: 'RUB', amount: 250.2, basis: 'from' } };
    expect(totals(checkoutItems(graph))[0]).toEqual({ amount: 375.3, currency: 'RUB', basis: 'from' });
  });

  it('retains unresolved stages and never charges a missing or stale selection', () => {
    const graph = trip();
    graph.selections.transport[0].optionId = 'gone';
    graph.edges[0].options[0].price!.amount = 0;
    graph.selections.hotels = [];
    const rows = checkoutItems(graph);
    expect(rows[0].price).toBeUndefined();
    expect(rows[1].selected).toBe(false);
    expect(rows[2].problem).toBeTruthy();
    expect(totals(rows)).toEqual([]);
    expect(checkoutLinks(rows[2], { kind: 'deeplink', primaryUrl: 'https://tutu.ru' })).toEqual([]);
  });

  it('does not carry progress to a replacement or a different party', () => {
    const graph = trip();
    const before = checkoutItems(graph);
    graph.edges[0].options[0].providerOfferId = 'replacement';
    expect(checkoutItems(graph)[0].version).not.toBe(before[0].version);
    graph.tripContext = { adults: 1 };
    const after = checkoutItems(graph);
    expect(after[1].version).not.toBe(before[1].version);
    expect(after.every(r => !!r.problem)).toBe(true);
  });

  it('switches from search to the exact link only on a successful resolution', () => {
    const row = checkoutItems(trip())[0];
    const url = 'https://mtp-deeplink.tutu.ru/api?x[0]=1%2F&x=3';
    expect(checkoutLinks(row)[0].destination).toBe('search');
    expect(checkoutLinks(row, { kind: 'deeplink', primaryUrl: url })[0]).toMatchObject({ destination: 'offer', url });
    expect(checkoutLinks(row, { kind: 'deeplink', primaryUrl: 'https://tutu.ru.fake.test/' })[0].destination).toBe('search');
    expect(tutuUrl('https://tutu.ru@fake.test')).toBeUndefined();
  });

  it('keeps split purchases in order and counts the itinerary once', () => {
    const row = checkoutItems(trip())[0];
    const parts = [{ url: 'https://tutu.ru/one', label: 'A → C' }, { url: 'https://tutu.ru/two', label: 'C → B' }];
    expect(checkoutLinks(row, { kind: 'separate_orders', parts }).map(link => link.url)).toEqual(parts.map(p => p.url));
    expect(totals([row])[0].amount).toBe(125.1);
  });
});

it('shows a demo fare estimate without counting it or exposing a purchase link', () => {
  const graph = trip();
  const offer = graph.edges[0].options[0];
  offer.bookability = 'not_bookable';
  offer.extensions = { synthetic: true };
  offer.price = { amount: 8200, currency: 'RUB', basis: 'search_total' };
  const rows = checkoutItems(graph);
  expect(rows[0]).toMatchObject({ price: { amount: 8200 }, counted: false, problem: expect.stringContaining('Демо-билет') });
  expect(checkoutLinks(rows[0])).toEqual([]);
  expect(totals(rows)).toEqual([{ amount: 300, currency: 'EUR' }]);
});
