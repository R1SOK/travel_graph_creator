import type { TransportChoice, TransportDecision } from './transportDecisions';
import type { BackendFlightSegment } from './backendGraph';
import type { FlightConnection } from './flightConnections';
import type { HotelChoice } from './hotelDecisions';

export type GraphStatus = 'candidate' | 'selected' | 'alternative' | 'unavailable' | 'rejected';

export type LocationKind = 'origin' | 'city' | 'airport' | 'hotel' | 'activity' | 'return';

export type TravelNodeData = {
  nodeId?: string;
  hotelChoice?: { cityNodeId: string; hotelNodeId: string };
  onHotelDecision?: (choice: HotelChoice, selected: boolean) => void;
  onHotelSearch?: (cityId: string) => void;
  hotelDecisionDisabled?: boolean;
  cityConfirmed?: boolean;
  onCityConfirm?: (cityId: string, confirmed: boolean) => void;
  onCityRemove?: (cityId: string) => void;
  onCityHandleClick?: (cityId: string, anchor: DOMRect) => void;
  title: string;
  subtitle?: string;
  detail?: string;
  price?: string;
  duration?: string;
  kind: LocationKind;
  status: GraphStatus;
  imageUrl?: string;
  bookingUrl?: string;
  introDelayMs?: number;
  exiting?: boolean;
  highlighted?: boolean;
  isPreview?: boolean;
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
  segments?: BackendFlightSegment[];
  connections?: FlightConnection[];
  connectionSummary?: string;
  displayedOnGraph?: boolean;
  choice?: TransportChoice;
  status?: GraphStatus;
  selfTransferNote?: string;
};

export type TransportEdgeData = {
  label: string;
  recommendation?: string[];
  onFindSimilar?: (choice: TransportChoice) => void;
  stageId?: string;
  branchIndex?: number;
  segmentIndex?: number;
  introDelayMs?: number;
  exiting?: boolean;
  highlighted?: boolean;
  isPreview?: boolean;
  labelGroup?: string;
  isHotel?: boolean;
  from?: string;
  to?: string;
  detail?: string;
  price?: string;
  duration?: string;
  status: GraphStatus;
  mode?: 'plane' | 'transfer';
  options?: TravelTransportOptionData[];
  connectionSummary?: string;
  flightSegment?: boolean;
  labelOffset?: number;
  outerDistance?: number;
  labelHeight?: number;
  collisionPosition?: { x: number; y: number };
  onLabelGeometry?: (id: string, rect: { x: number; y: number; width: number; height: number; dragging?: boolean } | undefined) => void;
  onLabelMeasure?: (edgeId: string, height: number) => void;
  outerRoute?: { side: 'top' | 'bottom'; lane: number };
  choice?: TransportChoice;
  onDecision?: (choice: TransportChoice, decision: TransportDecision) => void;
  onSelect?: () => void;
};
