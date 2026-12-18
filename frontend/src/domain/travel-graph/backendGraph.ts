export type VibeContent = { summary: string; stated: string[]; inferred: string[]; avoid: string[] };
export type TripVibe = VibeContent & { status: 'suggested' | 'confirmed'; sourceText: string };

export type Money = {
  amount: number;
  currency: string;
  basis?: 'search_total' | 'stay_total' | 'per_person' | 'from' | 'unknown';
};

export type BackendCityNode = {
  id: string;
  type: 'city';
  name: string;
  country?: string | null;
  visit?: { arriveOn?: string | null; departOn?: string | null; nights?: number | null };
  extensions?: {
    role?: 'origin' | 'destination' | 'intermediate';
    required?: boolean;
    notes?: string;
    purpose?: string | null;
    [key: string]: unknown;
  };
};

export type Booking = {
  kind?: string | null;
  primaryUrl?: string | null;
  fallbackUrl?: string | null;
  note?: string | null;
};
type ProviderRefs = { checkoutRef?: Record<string, unknown> | null; tutuOfferId?: string | null };

export type BackendHotelNode = {
  id: string;
  type: 'hotel';
  parentCityId: string;
  name: string;
  stars?: number | null;
  rating?: { value?: number | null; reviewCount?: number | null; label?: string | null };
  address?: string | null;
  photos?: string[];
  stay: { checkIn: string; checkOut: string; nights: number; adults: number; childrenAges?: number[] };
  summary: {
    bestOffer?: { price?: Money | null; total?: Money; [key: string]: unknown } | null;
  };
  booking?: Booking;
  providerRefs?: ProviderRefs;
};

export type BackendGraphNode = BackendCityNode | BackendHotelNode;

export type BackendStage = {
  id: string;
  fromCityNodeId: string;
  toCityNodeId: string;
  order: number;
  departureDate?: string | null;
  label?: string | null;
  required?: boolean;
  extensions?: {
    transportIntents?: Array<{ id?: string; mode?: string; enabled?: boolean; directOnly?: boolean | null; [key: string]: unknown }>;
    [key: string]: unknown;
  };
};

export type BackendFlightSegment = {
  from: { label: string; providerGeoPointId?: string };
  to: { label: string; providerGeoPointId?: string };
  departureAt?: string;
  arrivalAt?: string;
  durationMin?: number;
  carrier?: string | null;
  number?: string | null;
};

export type BackendTransportOption = {
  id: string;
  rank: number;
  price: Money | null;
  bookability?: string;
  providerOfferId?: string | null;
  durationMin: number;
  departureAt: string;
  arrivalAt: string;
  carriers?: string[];
  segments?: BackendFlightSegment[];
  extensions?: { synthetic?: boolean; partyPriceFrom?: Money | null; segmentDetailsAvailable?: boolean; selfTransfer?: boolean; selfTransferNote?: string | null };
  booking?: Booking;
  providerRefs?: ProviderRefs;
};

export type BackendTransportEdge = {
  id: string;
  type: 'transport';
  stageId: string;
  fromNodeId: string;
  toNodeId: string;
  mode: string;
  availability: 'available' | 'unavailable' | 'partial' | 'unknown';
  options: BackendTransportOption[];
  searchContext?: { adults?: number; children?: number; infants?: number; departureDate?: string };
  sourceMeta?: { partial?: boolean; hasMore?: boolean; [key: string]: unknown };
};

export type RouteChoiceGroup = {
  id: string;
  label?: string;
  required?: boolean;
  options: Array<{ id: string; label?: string; stageIds: string[] }>;
};

export type BackendTravelGraph = {
  schemaVersion: string;
  graphId: string;
  generatedAt?: string;
  locale?: string;
  currency?: string;
  tripContext?: { adults?: number; children?: number; infants?: number; childrenAges?: number[] };
  nodes: BackendGraphNode[];
  stages: BackendStage[];
  edges: BackendTransportEdge[];
  selections: {
    routes?: Array<{ groupId: string; optionId: string | null }>;
    transport: Array<{ stageId: string; edgeId: string; optionId: string }>;
    hotels: Array<{ cityNodeId: string; hotelNodeId: string }>;
  };
  meta?: { warnings?: Array<{ code: string; message: string; entityId?: string | null }> };
  extensions?: {
    routeChoiceGroups?: RouteChoiceGroup[];
    rejectedTransportOptions?: Array<{ stageId: string; edgeId: string; optionId: string }>;
    visibleTransportOptions?: Record<string, string[]>;
    hotelSearchPages?: Record<string, { page: number; hasMore: boolean }>;
    aviasalesPrices?: Record<string, { origin: string; destination: string; offers: Array<{ price: number; currency: string; departureAt?: string; airline?: string; transfers?: number; expiresAt?: string; url: string }> }>;
    vibe?: TripVibe;
    vibeGuide?: import('./vibe').VibeGuide;
    tripIntent?: { title?: string; startDate?: string | null; endDate?: string | null; currency?: string; vibe?: VibeContent | null };
    [key: string]: unknown;
  };
};

export function isBackendTravelGraph(value: unknown): value is BackendTravelGraph {
  if (!value || typeof value !== 'object') return false;
  const graph = value as Partial<BackendTravelGraph>;
  return (
    typeof graph.schemaVersion === 'string'
    && typeof graph.graphId === 'string'
    && Array.isArray(graph.nodes)
    && Array.isArray(graph.stages)
    && Array.isArray(graph.edges)
    && Boolean(graph.selections)
    && Array.isArray(graph.selections?.transport)
    && Array.isArray(graph.selections?.hotels)
  );
}

/** A partial planner response can be valid without containing a route worth showing yet. */
export function hasRenderableRoute(value: unknown): value is BackendTravelGraph {
  if (!isBackendTravelGraph(value)) return false;
  const cityIds = new Set(value.nodes.filter(node => node.type === 'city' && typeof node.name === 'string' && node.name.trim()).map(node => node.id));
  return cityIds.size >= 2 || value.nodes.some(node => node.type === 'hotel' && cityIds.has(node.parentCityId));
}
