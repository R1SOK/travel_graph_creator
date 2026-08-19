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
  imageUrl?: string;
  bookingUrl?: string;
};

export type TravelTransportOptionData = {
  id: string;
  label: string;
  price?: string;
  duration?: string;
  departureAt: string;
  arrivalAt: string;
  from?: string;
  to?: string;
  bookingUrl?: string;
  fallbackUrl?: string;
};

export type TransportEdgeData = {
  label: string;
  detail?: string;
  price?: string;
  duration?: string;
  status: GraphStatus;
  mode?: 'plane' | 'transfer';
  options?: TravelTransportOptionData[];
  labelOffset?: number;
  onSelect?: () => void;
};
