import type { Edge, Node } from '@xyflow/react';

import type { TransportEdgeData, TravelNodeData } from './types';
import type { BackendCityNode, BackendGraphNode, BackendHotelNode, BackendStage, BackendTravelGraph, Money } from './backendGraph';

type ProjectedGraph = { nodes: Node<TravelNodeData>[]; edges: Edge<TransportEdgeData>[] };

const modeLabels: Record<string, string> = {
  avia: 'перелёт', railway: 'поезд', bus: 'автобус', etrain: 'электричка',
  ferry: 'паром', car: 'автомобиль', local_transfer: 'трансфер', other: 'переезд',
};

function formatMoney(money?: Money): string | undefined {
  if (!money || !Number.isFinite(money.amount)) return undefined;
  const formatted = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(money.amount);
  return `${money.basis === 'from' ? 'от ' : ''}${formatted} ${money.currency === 'RUB' ? '₽' : money.currency}`;
}

function formatDuration(minutes?: number): string | undefined {
  if (minutes === undefined || !Number.isFinite(minutes)) return undefined;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} мин`;
  return remainder ? `${hours} ч ${remainder} мин` : `${hours} ч`;
}

function cityDetail(node: BackendCityNode): string | undefined {
  const visit = node.visit;
  if (!visit) return node.extensions?.notes || undefined;
  const dates = [visit.arriveOn, visit.departOn].filter(Boolean).join(' — ');
  const nights = visit.nights ? `${visit.nights} ноч.` : '';
  return [dates, nights, node.extensions?.notes].filter(Boolean).join(' · ') || undefined;
}

function hotelPrice(node: BackendHotelNode): string | undefined {
  const offer = node.summary.bestOffer;
  const price = formatMoney(offer?.price ?? offer?.total);
  return price ? `${price} за ${node.stay.nights} ноч.` : undefined;
}

function hotelDetail(node: BackendHotelNode): string | undefined {
  const offer = node.summary.bestOffer;
  const roomName = typeof offer?.roomName === 'string' ? offer.roomName : undefined;
  const mealName = typeof offer?.mealName === 'string' ? offer.mealName : undefined;
  return [node.address, roomName, mealName].filter(Boolean).join(' · ') || undefined;
}

function nodeImage(node: BackendGraphNode): TravelNodeData['imageUrl'] {
  if (node.type === 'hotel') return node.photos?.[0];
  return undefined;
}

function toNodeData(node: BackendGraphNode, selectedHotelIds: Set<string>): TravelNodeData {
  if (node.type === 'hotel') {
    return {
      title: node.name,
      subtitle: [node.stars ? `${node.stars}★` : undefined, node.rating?.value ? `рейтинг ${node.rating.value}` : undefined]
        .filter(Boolean).join(' · ') || undefined,
      detail: hotelDetail(node) || `${node.stay.nights} ноч.`,
      price: hotelPrice(node),
      kind: 'hotel',
      status: selectedHotelIds.has(node.id) ? 'selected' : 'candidate',
      imageUrl: nodeImage(node),
      bookingUrl: node.booking?.primaryUrl || node.booking?.fallbackUrl || undefined,
    };
  }
  return {
    title: node.name,
    subtitle: node.country || undefined,
    detail: cityDetail(node),
    kind: node.extensions?.role === 'origin' ? 'origin' : 'city',
    status: node.extensions?.required === false ? 'alternative' : 'candidate',
    imageUrl: nodeImage(node),
  };
}

function calculateLayers(cityNodes: BackendCityNode[], stages: BackendStage[]): Map<string, number> {
  const layers = new Map<string, number>();
  const sortedStages = [...stages].sort((left, right) => left.order - right.order);
  if (sortedStages[0]) layers.set(sortedStages[0].fromCityNodeId, 0);
  for (const stage of sortedStages) {
    const sourceLayer = layers.get(stage.fromCityNodeId) ?? stage.order;
    if (!layers.has(stage.fromCityNodeId)) layers.set(stage.fromCityNodeId, sourceLayer);
    if (!layers.has(stage.toCityNodeId)) layers.set(stage.toCityNodeId, sourceLayer + 1);
  }
  cityNodes.forEach(node => { if (!layers.has(node.id)) layers.set(node.id, 0); });
  return layers;
}

export function projectBackendGraph(graph: BackendTravelGraph): ProjectedGraph {
  const cityNodes = graph.nodes.filter((node): node is BackendCityNode => node.type === 'city');
  const hotelNodes = graph.nodes.filter((node): node is BackendHotelNode => node.type === 'hotel');
  const layers = calculateLayers(cityNodes, graph.stages);
  const selectedHotelIds = new Set(graph.selections.hotels.map(selection => selection.hotelNodeId));
  const selectedEdgeIds = new Set(graph.selections.transport.map(selection => selection.edgeId));
  const rowsByLayer = new Map<number, number>();

  const nodes: Node<TravelNodeData>[] = cityNodes
    .sort((left, right) => (layers.get(left.id) ?? 0) - (layers.get(right.id) ?? 0))
    .map(node => {
      const layer = layers.get(node.id) ?? 0;
      const row = rowsByLayer.get(layer) ?? 0;
      rowsByLayer.set(layer, row + 1);
      return { id: node.id, type: 'travel', position: { x: 40 + layer * 285, y: 80 + row * 190 }, data: toNodeData(node, selectedHotelIds) };
    });

  for (const hotel of hotelNodes) {
    const layer = (layers.get(hotel.parentCityId) ?? 0) + 1;
    const row = rowsByLayer.get(layer) ?? 0;
    rowsByLayer.set(layer, row + 1);
    nodes.push({ id: hotel.id, type: 'travel', position: { x: 40 + layer * 285, y: 80 + row * 190 }, data: toNodeData(hotel, selectedHotelIds) });
  }

  const stagesWithOffers = new Set(graph.edges.map(edge => edge.stageId));
  const stageEdges: Edge<TransportEdgeData>[] = graph.stages
    .filter(stage => !stagesWithOffers.has(stage.id))
    .map(stage => {
      const intent = stage.extensions?.transportIntents?.find(item => item.enabled !== false);
      return {
        id: `stage-${stage.id}`,
        source: stage.fromCityNodeId,
        target: stage.toCityNodeId,
        type: 'transport',
        data: {
          label: stage.label || modeLabels[intent?.mode ?? ''] || 'этап маршрута',
          detail: stage.departureDate || undefined,
          status: stage.required === false ? 'alternative' : 'candidate',
          mode: intent?.mode === 'avia' ? 'plane' : 'transfer',
        },
        style: stage.required === false ? { strokeDasharray: '4 5' } : undefined,
      };
    });

  const edgeCounts = new Map<string, number>();
  graph.edges.forEach(edge => edgeCounts.set(edge.stageId, (edgeCounts.get(edge.stageId) ?? 0) + 1));
  const edgeIndexes = new Map<string, number>();
  const transportEdges: Edge<TransportEdgeData>[] = graph.edges.map(edge => {
    const option = [...edge.options].sort((left, right) => left.rank - right.rank)[0];
    const unavailable = edge.availability === 'unavailable';
    const edgeIndex = edgeIndexes.get(edge.stageId) ?? 0;
    edgeIndexes.set(edge.stageId, edgeIndex + 1);
    const siblingCount = edgeCounts.get(edge.stageId) ?? 1;
    return {
      id: edge.id,
      source: edge.fromNodeId,
      target: edge.toNodeId,
      type: 'transport',
      data: {
        label: option?.carriers?.join(', ') || modeLabels[edge.mode] || 'переезд',
        price: formatMoney(option?.price),
        duration: formatDuration(option?.durationMin),
        status: unavailable ? 'unavailable' : selectedEdgeIds.has(edge.id) ? 'selected' : 'candidate',
        mode: edge.mode === 'avia' ? 'plane' : 'transfer',
        labelOffset: (edgeIndex - (siblingCount - 1) / 2) * 44,
        options: [...edge.options]
          .sort((left, right) => left.rank - right.rank)
          .map(item => ({
            id: item.id,
            label: item.carriers?.join(', ') || modeLabels[edge.mode] || 'Tutu',
            price: formatMoney(item.price),
            duration: formatDuration(item.durationMin),
            departureAt: item.departureAt,
            arrivalAt: item.arrivalAt,
            from: item.segments?.[0]?.from.label,
            to: item.segments ? item.segments[item.segments.length - 1]?.to.label : undefined,
            bookingUrl: item.booking?.primaryUrl || undefined,
            fallbackUrl: item.booking?.fallbackUrl || undefined,
          })),
      },
      style: unavailable ? { strokeDasharray: '4 5' } : undefined,
    };
  });

  const hotelEdges: Edge<TransportEdgeData>[] = hotelNodes.map(hotel => ({
    id: `hotel-${hotel.parentCityId}-${hotel.id}`,
    source: hotel.parentCityId,
    target: hotel.id,
    type: 'transport',
    data: { label: 'проживание', status: selectedHotelIds.has(hotel.id) ? 'selected' : 'candidate', mode: 'transfer' },
    style: { strokeDasharray: '4 5' },
  }));

  return { nodes, edges: [...stageEdges, ...transportEdges, ...hotelEdges] };
}
