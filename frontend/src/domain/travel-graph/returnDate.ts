import type { BackendTravelGraph } from './backendGraph';
import { activeRoute } from './tripProgress';

// Infer only an unambiguous there-and-back trip. A selected ticket's local arrival
// date takes precedence over departure, because overnight flights do occur.
export function inferReturnDate(graph: BackendTravelGraph): BackendTravelGraph {
  const route = activeRoute(graph);
  if (route.pending || route.stages.length !== 2) return graph;
  const [outbound, inbound] = route.stages;
  if (outbound.toCityNodeId !== inbound.fromCityNodeId || outbound.fromCityNodeId !== inbound.toCityNodeId || !outbound.departureDate) return graph;
  const city = graph.nodes.find(node => node.type === 'city' && node.id === outbound.toCityNodeId);
  const nights = city?.type === 'city' ? city.visit?.nights : undefined;
  if (!nights || nights < 1 || !Number.isInteger(nights)) return graph;
  const inferred = graph.extensions?.inferredReturnStageId === inbound.id;
  if ((inbound.departureDate && !inferred) || graph.selections.transport.some(item => item.stageId === inbound.id)) return graph;
  const selected = graph.selections.transport.find(item => item.stageId === outbound.id);
  const option = graph.edges.find(edge => edge.id === selected?.edgeId && edge.stageId === outbound.id)?.options.find(item => item.id === selected?.optionId);
  const arrival = option?.arrivalAt?.slice(0, 10) || outbound.departureDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(arrival)) return graph;
  const date = new Date(`${arrival}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return graph;
  date.setUTCDate(date.getUTCDate() + nights);
  const departureDate = date.toISOString().slice(0, 10);
  if (inferred && inbound.departureDate === departureDate && city?.type === 'city' && city.visit?.arriveOn === arrival && city.visit?.departOn === departureDate) return graph;
  const draft = graph.extensions?.planningDraft;
  const planningDraft = draft && typeof draft === 'object' && !Array.isArray(draft) ? draft as Record<string, unknown> : undefined;
  const draftStages = planningDraft?.stages;
  const draftNodes = planningDraft?.nodes;
  return {
    ...graph,
    stages: graph.stages.map(stage => stage.id === inbound.id ? { ...stage, departureDate } : stage),
    nodes: graph.nodes.map(node => node.id === outbound.toCityNodeId && node.type === 'city' ? { ...node, visit: { ...node.visit, arriveOn: arrival, departOn: departureDate } } : node),
    edges: inbound.departureDate !== departureDate ? graph.edges.filter(edge => edge.stageId !== inbound.id) : graph.edges,
    extensions: { ...graph.extensions, inferredReturnStageId: inbound.id,
      ...(planningDraft ? { planningDraft: { ...planningDraft,
        ...(Array.isArray(draftStages) ? { stages: draftStages.map(stage => stage && typeof stage === 'object' && stage.id === inbound.id ? { ...stage, departureDate } : stage) } : {}),
        ...(Array.isArray(draftNodes) ? { nodes: draftNodes.map(node => node && typeof node === 'object' && node.id === outbound.toCityNodeId ? { ...node, visitIntent: { ...node.visitIntent, arriveOn: arrival, departOn: departureDate } } : node) } : {}),
      } } : {}),
    },
  };
}
