import type { BackendTravelGraph } from './backendGraph';

export function orderedStages(graph: BackendTravelGraph) {
  return [...graph.stages].sort((a, b) => a.order - b.order);
}

export function tripProgress(graph: BackendTravelGraph) {
  const stages = orderedStages(graph);
  const selected = new Set(graph.selections.transport.map(item => item.stageId));
  const nextIndex = stages.findIndex(stage => !selected.has(stage.id));
  return { stages, nextIndex, complete: stages.length > 0 && nextIndex === -1 };
}

export function visibleTripGraph(graph: BackendTravelGraph): BackendTravelGraph {
  const { stages, nextIndex } = tripProgress(graph);
  const visibleStages = nextIndex < 0 ? stages : stages.slice(0, nextIndex + 1);
  const stageIds = new Set(visibleStages.map(stage => stage.id));
  const cityIds = new Set(visibleStages.flatMap(stage => [stage.fromCityNodeId, stage.toCityNodeId]));
  if (!stages.length) graph.nodes.filter(node => node.type === 'city').forEach(node => cityIds.add(node.id));
  return { ...graph, stages: visibleStages, edges: graph.edges.filter(edge => stageIds.has(edge.stageId)),
    nodes: graph.nodes.filter(node => node.type === 'city' ? cityIds.has(node.id) : cityIds.has(node.parentCityId)) };
}
