import { describe, expect, it } from 'vitest';
import { flightConnections, flightSummary, formatAirportTime } from './flightConnections';
import type { BackendFlightSegment } from './backendGraph';

const segments: BackendFlightSegment[] = [
  { from: { label: 'Москва (VKO)' }, to: { label: 'Стамбул — Новый (IST), терм. A' }, arrivalAt: '2026-12-01T14:00:00+03:00' },
  { from: { label: 'Стамбул — Новый (IST), терм. B' }, to: { label: 'Нью-Йорк (JFK)' }, departureAt: '2026-12-01T16:00:00+03:00' },
];

describe('flight connections', () => {
  it('keeps airport names, calculates waiting time and distinguishes terminals from airports', () => {
    expect(flightConnections(segments)).toEqual([{
      arrivalAirport: segments[0].to.label, departureAirport: segments[1].from.label,
      airportChanged: false, waitMinutes: 120,
    }]);
  });
  it('marks an airport change and uses timestamp offsets for the waiting time', () => {
    const changed = [{ ...segments[0], arrivalAt: '2026-12-01T14:00:00+02:00' },
      { ...segments[1], from: { label: 'Стамбул (SAW)' }, departureAt: '2026-12-01T16:00:00+03:00' }];
    expect(flightConnections(changed)[0]).toMatchObject({ airportChanged: true, waitMinutes: 60 });
  });
  it('does not turn missing itinerary details into a nonstop claim', () => {
    expect(flightSummary()).toBe('Пересадки не уточнены');
    expect(formatAirportTime('2026-12-01T16:00:00-05:00')).toBe('01.12 16:00');
  });
  it('does not invent waiting time for missing or contradictory timestamps', () => {
    expect(flightConnections([{ ...segments[0], arrivalAt: undefined }, segments[1]])[0].waitMinutes).toBeUndefined();
    expect(flightConnections([{ ...segments[0], arrivalAt: '2026-12-02T14:00:00+03:00' }, segments[1]])[0].waitMinutes).toBeUndefined();
  });
});
