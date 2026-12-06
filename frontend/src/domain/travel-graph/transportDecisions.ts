import type { BackendTravelGraph } from './backendGraph';
import type { GraphStatus, TransportEdgeData } from './types';

export type TransportChoice = { stageId: string; edgeId: string; optionId: string };
export type TransportDecision = 'confirm' | 'reject' | 'reset';

export function sameTransportChoice(left?: TransportChoice, right?: TransportChoice): boolean {
  return Boolean(left && right && left.stageId === right.stageId && left.edgeId === right.edgeId && left.optionId === right.optionId);
}

export function transportStatus(graph: BackendTravelGraph, choice: TransportChoice): GraphStatus {
  const edge = graph.edges.find(item => item.id === choice.edgeId && item.stageId === choice.stageId);
  if (!edge || edge.availability === 'unavailable') return 'unavailable';
  if (graph.extensions?.rejectedTransportOptions?.some(item => sameTransportChoice(item, choice))) return 'rejected';
  if (graph.selections.transport.some(item => sameTransportChoice(item, choice))) return 'selected';
  return graph.selections.transport.some(item => item.stageId === choice.stageId) ? 'alternative' : 'candidate';
}

export function applyTransportDecision(graph: BackendTravelGraph, choice: TransportChoice, decision: TransportDecision): BackendTravelGraph {
  const edge = graph.edges.find(item => item.id === choice.edgeId && item.stageId === choice.stageId);
  if (!edge || !edge.options.some(option => option.id === choice.optionId) || (decision === 'confirm' && edge.availability === 'unavailable')) return graph;
  const selected = graph.selections.transport.filter(item => decision === 'confirm' ? item.stageId !== choice.stageId : !sameTransportChoice(item, choice));
  const rejected = (graph.extensions?.rejectedTransportOptions ?? []).filter(item => !sameTransportChoice(item, choice));
  if (decision === 'confirm') selected.push({ ...choice });
  if (decision === 'reject') rejected.push({ ...choice });
  return { ...graph, selections: { ...graph.selections, transport: selected },
    extensions: { ...graph.extensions, rejectedTransportOptions: rejected } };
}

export function refreshTransportData(data: TransportEdgeData, graph?: BackendTravelGraph): TransportEdgeData {
  if (!graph) return data;
  const selected = data.choice && graph.selections.transport.find(item => item.stageId === data.choice?.stageId);
  return { ...data, status: data.choice ? transportStatus(graph, data.choice) : data.status,
    options: data.options?.filter(option => !selected || (option.choice && sameTransportChoice(option.choice, selected)))
      .map(option => ({ ...option, status: option.choice ? transportStatus(graph, option.choice) : option.status })) };
}
