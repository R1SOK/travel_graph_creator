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
  return { ...graph, stages: orderedStages(graph) };
}
