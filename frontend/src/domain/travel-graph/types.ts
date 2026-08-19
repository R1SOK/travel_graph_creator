export type GraphStatus = 'candidate' | 'selected' | 'alternative' | 'unavailable';

export type LocationKind = 'origin' | 'city' | 'airport' | 'hotel' | 'activity' | 'return';

export type TravelNodeData = {
  title: string;
  subtitle?: string;
  detail?: string;
  price?: string;
  duration?: string;
  kind: LocationKind;
  status: GraphStatus;
  image?: 'samara' | 'bangkok' | 'phuket' | 'hotel';
};

export type TransportEdgeData = {
  label: string;
  price?: string;
  duration?: string;
  status: GraphStatus;
  mode?: 'plane' | 'transfer';
};

export type RouteScenarioId = 'bangkok-phuket' | 'phuket-only';

export type TravelSelections = {
  fareId?: string;
  hotelId?: string;
  rateId?: string;
  routeId?: RouteScenarioId;
  transportOfferId?: string;
};

export type TravelGraphPatch = {
  selectedRoute?: RouteScenarioId;
  hotelBudgetMax?: number;
};
