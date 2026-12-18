import { tutuUrl } from './checkout';
import { sameTransportChoice, transportStatus, type TransportChoice } from './transportDecisions';
import { curatedOffers } from './offerSelection';
import { manualEdits } from './manualEdits';

import type { Edge, Node } from '@xyflow/react';

import { flightConnections, flightSummary, formatMinutes, formatAirportTime } from './flightConnections';

import type { TransportEdgeData, TravelNodeData } from './types';
import type { BackendCityNode, BackendGraphNode, BackendHotelNode, BackendStage, BackendTravelGraph, BackendTransportEdge, BackendTransportOption, Money } from './backendGraph';

type ProjectedGraph = { nodes: Node<TravelNodeData>[]; edges: Edge<TransportEdgeData>[] };

const COLUMN_GAP = 440;

const modeLabels: Record<string, string> = {
  avia: 'перелёт', railway: 'поезд', bus: 'автобус', etrain: 'электричка',
  ferry: 'паром', car: 'автомобиль', local_transfer: 'трансфер', other: 'переезд',
};

function offerLabel(mode: string, option?: BackendTransportOption) {
  const label = option?.carriers?.join(', ') || modeLabels[mode] || 'переезд';
  return option?.extensions?.synthetic ? `Демо · ${label}` : label;
}

function formatMoney(money?: Money | null): string | undefined {
  if (!money || money.amount <= 0 || !Number.isFinite(money.amount)) return undefined;
  const formatted = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(money.amount);
  return `${money.basis === 'from' ? 'от ' : ''}${formatted} ${money.currency === 'RUB' ? '₽' : money.currency}${money.basis === 'per_person' ? ' за место' : ''}`;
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

function toNodeData(node: BackendGraphNode, selectedHotelIds: Set<string>, confirmedCityIds: Set<string>): TravelNodeData {
  if (node.type === 'hotel') {
    return {
      nodeId: node.id,
      hotelChoice: { cityNodeId: node.parentCityId, hotelNodeId: node.id },
      title: node.name,
      subtitle: [node.stars ? `${node.stars}★` : undefined, node.rating?.value ? `рейтинг ${node.rating.value}` : undefined]
        .filter(Boolean).join(' · ') || undefined,
      detail: hotelDetail(node) || `${node.stay.nights} ноч.`,
      price: hotelPrice(node),
      kind: 'hotel',
      status: selectedHotelIds.has(node.id) ? 'selected' : 'candidate',
      imageUrl: nodeImage(node),
      bookingUrl: tutuUrl(node.booking?.primaryUrl) || tutuUrl(node.booking?.fallbackUrl),
    };
  }
  return {
    nodeId: node.id,
    title: node.name,
    subtitle: node.country || undefined,
    detail: cityDetail(node),
    kind: node.extensions?.role === 'origin' ? 'origin' : 'city',
    status: confirmedCityIds.has(node.id) ? 'selected' : node.extensions?.required === false ? 'alternative' : 'candidate',
    imageUrl: nodeImage(node),
  };
}

function calculateLayers(cityNodes: BackendCityNode[], stages: BackendStage[], stageSpans: Map<string, number>): Map<string, number> {
  const layers = new Map<string, number>();
  const sortedStages = [...stages].sort((left, right) => left.order - right.order);
  if (sortedStages[0]) layers.set(sortedStages[0].fromCityNodeId, 0);
  for (const stage of sortedStages) {
    const sourceLayer = layers.get(stage.fromCityNodeId) ?? stage.order;
    if (!layers.has(stage.fromCityNodeId)) layers.set(stage.fromCityNodeId, sourceLayer);
    if (!layers.has(stage.toCityNodeId)) layers.set(stage.toCityNodeId, sourceLayer + (stageSpans.get(stage.id) ?? 1));
  }
  cityNodes.forEach(node => { if (!layers.has(node.id)) layers.set(node.id, 0); });
  return layers;
}

export function projectBackendGraph(graph: BackendTravelGraph, exitingStageId?: string, previewChoice?: TransportChoice): ProjectedGraph {
  const cityNodes = graph.nodes.filter((node): node is BackendCityNode => node.type === 'city');
  const cityNames = new Map(cityNodes.map(city => [city.id, city.name]));
  const selectedByStage = new Map(graph.selections.transport.map(choice => [choice.stageId, choice]));
  const confirmedCityIds = new Set(graph.stages.filter(stage => selectedByStage.has(stage.id)).map(stage => stage.toCityNodeId));
  const manuallyConfirmedCityIds = new Set(manualEdits(graph).confirmedCityIds);
  manuallyConfirmedCityIds.forEach(id => confirmedCityIds.add(id));
  const visibleHotelCount = new Map<string, number>();
  const hotelNodes = graph.nodes.filter((node): node is BackendHotelNode => node.type === 'hotel')
    .filter(hotel => {
      const selected = graph.selections.hotels.find(item => item.cityNodeId === hotel.parentCityId);
      if (selected) return selected.hotelNodeId === hotel.id;
      const count = visibleHotelCount.get(hotel.parentCityId) ?? 0;
      visibleHotelCount.set(hotel.parentCityId, count + 1);
      return count < 3;
    });
  const curated = new Map(graph.stages.map(stage => [stage.id, curatedOffers(graph, stage.id)]));
  const stageSpans = new Map<string, number>();
  for (const edge of graph.edges) {
    const visible = edge.options.filter(option => curated.get(edge.stageId)?.visible.some(item => item.edge.id === edge.id && item.option.id === option.id));
    const count = edge.mode === 'avia' ? Math.max(1, ...visible.map(option => option.segments?.length ?? 1)) : 1;
    stageSpans.set(edge.stageId, Math.max(stageSpans.get(edge.stageId) ?? 1, count));
  }
  const layers = calculateLayers(cityNodes, graph.stages, stageSpans);
  const hotelsPerLayer = new Map<number, number>();
  for (const hotel of hotelNodes) {
    const layer = layers.get(hotel.parentCityId) ?? 0;
    hotelsPerLayer.set(layer, (hotelsPerLayer.get(layer) ?? 0) + 1);
  }
  // Only widen adjacent city columns when hotels in both columns need the space.
  // A single city's hotel row sits below the route and does not push cities apart.
  const hotelLayers = [...hotelsPerLayer.entries()].sort(([a], [b]) => a - b);
  let columnGap = COLUMN_GAP;
  for (let i = 1; i < hotelLayers.length; i++) {
    const [previousLayer, previousCount] = hotelLayers[i - 1];
    const [layer, count] = hotelLayers[i];
    const groupWidth = ((previousCount - 1) + (count - 1)) * 110 + 200;
    columnGap = Math.max(columnGap, groupWidth / (layer - previousLayer));
  }
  const selectedHotelIds = new Set(graph.selections.hotels.map(selection => selection.hotelNodeId));
  const rowsByLayer = new Map<number, number>();

  const nodes: Node<TravelNodeData>[] = cityNodes
    .sort((left, right) => (layers.get(left.id) ?? 0) - (layers.get(right.id) ?? 0))
    .map(node => {
      const layer = layers.get(node.id) ?? 0;
      const row = rowsByLayer.get(layer) ?? 0;
      rowsByLayer.set(layer, row + 1);
      return { id: node.id, type: 'travel', position: { x: 40 + layer * columnGap, y: 80 + row * 190 }, data: { ...toNodeData(node, selectedHotelIds, confirmedCityIds), cityConfirmed: manuallyConfirmedCityIds.has(node.id) } };
    });

  const hotelRows = new Map<number, number>();
  const hotelStartY = Math.max(80, ...nodes.map(node => node.position.y)) + 300;
  for (const hotel of hotelNodes) {
    const layer = layers.get(hotel.parentCityId) ?? 0;
    const row = hotelRows.get(layer) ?? 0;
    hotelRows.set(layer, row + 1);
    const count = hotelsPerLayer.get(layer) ?? 1;
    nodes.push({ id: hotel.id, type: 'travel', position: { x: 40 + layer * columnGap + (row - (count - 1) / 2) * 220 - 11, y: hotelStartY }, data: toNodeData(hotel, selectedHotelIds, confirmedCityIds) });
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
          stageId: stage.id,
          from: cityNames.get(stage.fromCityNodeId), to: cityNames.get(stage.toCityNodeId),
          detail: stage.departureDate || undefined,
          connectionSummary: stage.departureDate ? 'Варианты ещё не загружены' : 'Выбрать дату поездки',
          status: stage.required === false ? 'alternative' : 'candidate',
          mode: intent?.mode === 'avia' ? 'plane' : 'transfer',
        },
        style: stage.required === false ? { strokeDasharray: '4 5' } : undefined,
      };
    });

  const branches = graph.edges.flatMap<{ edge: BackendTransportEdge; option: BackendTransportOption | undefined }>(edge => {
    const selected = selectedByStage.get(edge.stageId);
    const showExiting = selected && edge.stageId === exitingStageId;
    if (selected && !showExiting && selected.edgeId !== edge.id) return [];
    const options = [...edge.options].sort((left, right) => left.rank - right.rank)
      .filter(option => selected ? (selected.edgeId === edge.id && option.id === selected.optionId) || (showExiting && curated.get(edge.stageId)?.visible.some(item => item.edge.id === edge.id && item.option.id === option.id)) : curated.get(edge.stageId)?.visible.some(item => item.edge.id === edge.id && item.option.id === option.id) || sameTransportChoice(previewChoice, { stageId: edge.stageId, edgeId: edge.id, optionId: option.id }));
    return options.length ? options.map(option => ({ edge, option })) : selected || edge.options.length ? [] : [{ edge, option: undefined }];
  });
  const edgeCounts = new Map<string, number>();
  branches.forEach(({ edge }) => { edgeCounts.set(edge.stageId, (edgeCounts.get(edge.stageId) ?? 0) + 1); });
  const stagesWithConnections = new Set(branches.filter(({ edge, option }) => edge.mode === 'avia' && (option?.segments?.length ?? 0) > 1 && option?.extensions?.segmentDetailsAvailable !== false).map(({ edge }) => edge.stageId));
  const edgeIndexes = new Map<string, number>();
  const transportEdges: Edge<TransportEdgeData>[] = branches.flatMap(({ edge, option }) => {
    const choice = option ? { stageId: edge.stageId, edgeId: edge.id, optionId: option.id } : undefined;
    const selectedChoice = selectedByStage.get(edge.stageId);
    const exiting = Boolean(selectedChoice && edge.stageId === exitingStageId && (!choice || choice.edgeId !== selectedChoice.edgeId || choice.optionId !== selectedChoice.optionId));
    const unavailable = edge.availability === 'unavailable';
    const edgeIndex = edgeIndexes.get(edge.stageId) ?? 0;
    edgeIndexes.set(edge.stageId, edgeIndex + 1);
    const siblingCount = edgeCounts.get(edge.stageId) ?? 1;
    const projected: Edge<TransportEdgeData> = {
      id: option ? `${edge.id}:option:${option.id}` : edge.id,
      source: edge.fromNodeId,
      target: edge.toNodeId,
      type: 'transport',
      data: {
        label: offerLabel(edge.mode, option),
        recommendation: choice && !option?.extensions?.synthetic ? curated.get(edge.stageId)?.labels[`${edge.id}:${option?.id}`] : undefined,
        stageId: edge.stageId, branchIndex: edgeIndex, exiting, labelGroup: stagesWithConnections.has(edge.stageId) ? undefined : edge.stageId,
        from: cityNames.get(edge.fromNodeId), to: cityNames.get(edge.toNodeId),
        price: formatMoney(option?.price),
        duration: formatDuration(option?.durationMin),
        status: choice ? transportStatus(graph, choice) : unavailable ? 'unavailable' : 'candidate',
        choice,
        mode: edge.mode === 'avia' ? 'plane' : 'transfer',
        connectionSummary: unavailable ? 'Предложения не найдены' : option?.extensions?.synthetic ? 'Цена ориентировочная' : edge.mode === 'avia' ? flightSummary(option) : undefined,
        labelOffset: (edgeIndex - (siblingCount - 1) / 2) * (stagesWithConnections.has(edge.stageId) ? 210 : 44),
        options: [...edge.options]
          .sort((left, right) => left.rank - right.rank)
          .filter(item => !selectedByStage.has(edge.stageId) || selectedByStage.get(edge.stageId)?.optionId === item.id)
          .map(item => ({
            id: item.id,
            label: offerLabel(edge.mode, item),
            synthetic: item.extensions?.synthetic,
            price: formatMoney(item.price),
            duration: formatDuration(item.durationMin),
            departureAt: item.departureAt,
            arrivalAt: item.arrivalAt,
            from: item.segments?.[0]?.from.label,
            to: item.segments ? item.segments[item.segments.length - 1]?.to.label : undefined,
            bookingUrl: tutuUrl(item.booking?.primaryUrl),
            fallbackUrl: tutuUrl(item.booking?.fallbackUrl),
            segments: edge.mode === 'avia' && item.extensions?.segmentDetailsAvailable !== false ? item.segments : undefined,
            connections: edge.mode === 'avia' ? flightConnections(item.segments) : undefined,
            connectionSummary: edge.mode === 'avia' && !item.extensions?.synthetic ? flightSummary(item) : undefined,
            displayedOnGraph: branches.some(branch => branch.edge.id === edge.id && branch.option?.id === item.id),
            choice: { stageId: edge.stageId, edgeId: edge.id, optionId: item.id },
            status: transportStatus(graph, { stageId: edge.stageId, edgeId: edge.id, optionId: item.id }),
            selfTransferNote: item.extensions?.selfTransfer
              ? item.extensions.selfTransferNote || 'Отдельные билеты: самостоятельная пересадка'
              : undefined,
          })),
      },
      style: unavailable ? { strokeDasharray: '4 5' } : undefined,
    };
    const segments = option?.segments ?? [];
    if (!option || edge.mode !== 'avia' || segments.length < 2 || option?.extensions?.segmentDetailsAvailable === false) return [projected];
    const source = nodes.find(node => node.id === edge.fromNodeId);
    const target = nodes.find(node => node.id === edge.toNodeId);
    if (!source || !target) return [projected];
    const returning = target.position.x < source.position.x;
    const stops = flightConnections(segments).map((connection, index) => {
      const id = `connection:${edge.id}:${option.id}:${index}`;
      nodes.push({
        id, type: 'travel',
        position: {
          x: source.position.x + (target.position.x - source.position.x) * (index + 1) / segments.length,
          y: (source.position.y + target.position.y) / 2 + (edgeIndex - (siblingCount - 1) / 2) * 210,
        },
        data: {
          title: connection.arrivalAirport, kind: 'airport', status: projected.data!.status, exiting,
          subtitle: connection.airportChanged ? 'Смена аэропорта' : 'Пересадка',
          duration: connection.waitMinutes === undefined ? 'Время пересадки не указано' : `Ожидание ${formatMinutes(connection.waitMinutes)}`,
          detail: [
            connection.airportChanged ? `Следующий вылет: ${connection.departureAirport}` : '',
            `Прилёт ${formatAirportTime(segments[index].arrivalAt)}`,
            `Вылет ${formatAirportTime(segments[index + 1].departureAt)}`,
          ].filter(Boolean).join(' · '),
        },
      });
      return id;
    });
    const itinerary = [edge.fromNodeId, ...stops, edge.toNodeId];
    return segments.map((segment, index): Edge<TransportEdgeData> => ({
      ...projected,
      id: `${projected.id}:segment:${index}`, source: itinerary[index], target: itinerary[index + 1],
      sourceHandle: returning ? 'source-left' : 'source-right',
      targetHandle: returning ? 'target-right' : 'target-left',
      data: {
        ...projected.data!,
        label: [segment.carrier, segment.number].filter(Boolean).join(' · ') || `Перелёт ${index + 1}`,
        from: segment.from.label, to: segment.to.label,
        duration: formatMinutes(segment.durationMin), labelOffset: 0,
        connectionSummary: `Перелёт ${index + 1} из ${segments.length}`,
        segmentIndex: index, labelGroup: undefined,
        price: index === 0 && projected.data?.price ? `${projected.data.price} за билет` : undefined,
        flightSegment: true,
        outerRoute: undefined,
      },
    }));
  });

  const hotelEdges: Edge<TransportEdgeData>[] = hotelNodes.map(hotel => ({
    id: `hotel-${hotel.parentCityId}-${hotel.id}`,
    source: hotel.parentCityId,
    target: hotel.id,
    type: 'transport',
    sourceHandle: 'source-bottom',
    targetHandle: 'target-top',
    data: { label: 'проживание', isHotel: true, from: cityNames.get(hotel.parentCityId), to: hotel.name, status: selectedHotelIds.has(hotel.id) ? 'selected' : 'candidate', mode: 'transfer' },
    style: { strokeDasharray: '4 5' },
  }));

  const edges = [...stageEdges, ...transportEdges, ...hotelEdges].map(edge => ({
    ...edge, sourceHandle: edge.sourceHandle ?? 'source-right', targetHandle: edge.targetHandle ?? 'target-left',
  }));
  const positions = new Map(nodes.map(node => [node.id, node.position]));
  const connections = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (!connections.has(edge.source)) connections.set(edge.source, new Set());
    connections.get(edge.source)!.add(edge.target);
  }
  const lanes = { top: 0, bottom: 0 };
  for (const edge of edges) {
    if (edge.id.startsWith('hotel-') || !edge.data || edge.data.flightSegment) continue;
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) continue;
    const returnsToEarlierCity = target.x < source.x;
    const hasReverseConnection = connections.get(edge.target)?.has(edge.source);
    if (!returnsToEarlierCity && !hasReverseConnection) continue;
    const side = returnsToEarlierCity ? 'bottom' : 'top';
    edge.sourceHandle = returnsToEarlierCity ? 'source-left' : 'source-right';
    edge.targetHandle = returnsToEarlierCity ? 'target-right' : 'target-left';
    edge.data = {
      ...edge.data,
      labelOffset: 0,
      outerRoute: { side, lane: lanes[side]++ },
    };
  }
  return { nodes, edges };
}

// Preview an offer without changing the saved graph or repositioning the visible branches.
export function projectGraphWithOfferPreview(graph: BackendTravelGraph, previewChoice?: TransportChoice, exitingStageId?: string): ProjectedGraph {
  const base = projectBackendGraph(graph, exitingStageId);
  if (!previewChoice || base.edges.some(edge => sameTransportChoice(edge.data?.choice, previewChoice))) return base;

  const expanded = projectBackendGraph(graph, exitingStageId, previewChoice);
  const extraEdges = expanded.edges.filter(edge => sameTransportChoice(edge.data?.choice, previewChoice));
  if (!extraEdges.length) return base;
  const existingNodeIds = new Set(base.nodes.map(node => node.id));
  const neededNodeIds = new Set(extraEdges.flatMap(edge => [edge.source, edge.target]));
  const extraNodes = expanded.nodes.filter(node => neededNodeIds.has(node.id) && !existingNodeIds.has(node.id))
    .map(node => ({ ...node, data: { ...node.data, isPreview: true } }));
  const laneCounts = { top: 0, bottom: 0 };
  for (const edge of base.edges) {
    const route = edge.data?.outerRoute;
    if (route) laneCounts[route.side] = Math.max(laneCounts[route.side], route.lane + 1);
  }
  return {
    nodes: [...base.nodes, ...extraNodes],
    edges: [...base.edges, ...extraEdges.map(edge => ({
      ...edge,
      data: edge.data ? { ...edge.data, isPreview: true, labelGroup: undefined,
        outerRoute: edge.data.outerRoute ? { ...edge.data.outerRoute, lane: laneCounts[edge.data.outerRoute.side]++ } : undefined } : edge.data,
    }))],
  };
}
