import type { BackendFlightSegment, BackendTransportOption } from './backendGraph';

export type FlightConnection = {
  arrivalAirport: string;
  departureAirport: string;
  airportChanged: boolean;
  waitMinutes?: number;
};

export function formatMinutes(minutes?: number): string | undefined {
  if (minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return undefined;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} ч` : '', rest || !hours ? `${rest} мин` : ''].filter(Boolean).join(' ');
}

function airportIdentity(endpoint: BackendFlightSegment['from']): string {
  const iata = endpoint.label.match(/\(([A-Z]{3})\)/)?.[1]
    ?? endpoint.label.match(/,\s*([A-Z]{3})(?:\s|,|$)/)?.[1];
  return iata ?? endpoint.providerGeoPointId ?? endpoint.label.split(/,\s*терм/i)[0].trim().toLowerCase();
}

export function flightConnections(segments: BackendFlightSegment[] = []): FlightConnection[] {
  return segments.slice(0, -1).map((segment, index) => {
    const next = segments[index + 1];
    const arrival = Date.parse(segment.arrivalAt ?? '');
    const departure = Date.parse(next.departureAt ?? '');
    const minutes = (departure - arrival) / 60_000;
    return {
      arrivalAirport: segment.to.label,
      departureAirport: next.from.label,
      airportChanged: airportIdentity(segment.to) !== airportIdentity(next.from),
      waitMinutes: Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes) : undefined,
    };
  });
}

export function flightSummary(option?: BackendTransportOption): string {
  if (!option?.segments?.length || option.extensions?.segmentDetailsAvailable === false) return 'Пересадки не уточнены';
  const count = option.segments.length - 1;
  if (!count) return 'Без пересадок';
  const ending = count % 10 === 1 && count % 100 !== 11 ? 'пересадка'
    : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'пересадки' : 'пересадок';
  return `${count} ${ending}`;
}

// API timestamps carry the local offset of each airport; keep that local time.
export function formatAirportTime(value?: string): string {
  if (!value) return 'Время не указано';
  const parts = value.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return parts ? `${parts[2]}.${parts[1]} ${parts[3]}:${parts[4]}` : value;
}
