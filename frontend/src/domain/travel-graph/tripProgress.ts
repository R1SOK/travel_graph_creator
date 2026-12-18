import type { BackendTravelGraph } from './backendGraph';

export function orderedStages(graph: BackendTravelGraph) {
  return [...graph.stages].sort((a, b) => a.order - b.order);
}

function routeChoice(graph: BackendTravelGraph, groupId: string, optionId: string | null) {
  const group = graph.extensions?.routeChoiceGroups?.find(item => item.id === groupId);
  if (!group) return undefined;
  if (optionId === null) return group.required === false ? [] : undefined;
  const ids = group.options.find(option => option.id === optionId)?.stageIds;
  return ids?.length && ids.every(id => graph.stages.some(stage => stage.id === id)) ? ids : undefined;
}

export function selectRoute(graph: BackendTravelGraph, groupId: string, optionId: string | null) {
  if (!routeChoice(graph, groupId, optionId)) return graph;
  const routes = graph.selections.routes ?? [];
  if (routes.find(item => item.groupId === groupId)?.optionId === optionId) return graph;
  return { ...graph, selections: { ...graph.selections, routes: [...routes.filter(item => item.groupId !== groupId), { groupId, optionId }] } };
}

export function selectedRouteOption(graph: BackendTravelGraph, groupId: string) {
  const choice = graph.selections.routes?.find(item => item.groupId === groupId);
  return choice && routeChoice(graph, groupId, choice.optionId) ? choice.optionId : undefined;
}

export function activeRoute(graph: BackendTravelGraph) {
  const groups = graph.extensions?.routeChoiceGroups ?? [];
  const allStages = orderedStages(graph);
  if (!groups.length) {
    return { stages: allStages, cityIds: new Set(graph.nodes.filter(node => node.type === 'city').map(node => node.id)), pending: false, conflict: false };
  }

  const excluded = new Set<string>();
  const paths: string[][] = [];
  for (const group of groups) {
    const optionId = selectedRouteOption(graph, group.id);
    if (optionId === undefined) return { stages: [], cityIds: new Set<string>(), pending: true, conflict: false };
    const path = routeChoice(graph, group.id, optionId) ?? [];
    paths.push(path);
    const chosen = new Set(path);
    for (const option of group.options) {
      for (const id of option.stageIds) if (!chosen.has(id)) excluded.add(id);
    }
  }

  if (paths.some(path => path.some(id => excluded.has(id)))) {
    return { stages: [], cityIds: new Set<string>(), pending: true, conflict: true };
  }

  let stages = allStages.filter(stage => !excluded.has(stage.id));
  const byId = new Map(stages.map(stage => [stage.id, stage]));
  // The chosen option defines the order of its own legs, even when order hints tie.
  for (const path of paths) {
    const ids = new Set(path);
    const ordered = [...ids].filter(id => byId.has(id));
    let index = 0;
    stages = stages.map(stage => ids.has(stage.id) ? byId.get(ordered[index++])! : stage);
  }
  const cityIds = new Set(stages.flatMap(stage => [stage.fromCityNodeId, stage.toCityNodeId]));
  return { stages, cityIds, pending: false, conflict: false };
}

export function tripProgress(graph: BackendTravelGraph) {
  const route = activeRoute(graph);
  const { stages } = route;
  const selected = new Set(graph.selections.transport.map(item => item.stageId));
  const nextIndex = stages.findIndex(stage => !selected.has(stage.id));
  const selectedCount = stages.filter(stage => selected.has(stage.id)).length;
  return { ...route, selectedCount, nextIndex, complete: stages.length > 0 && nextIndex === -1 };
}

export function visibleTripGraph(graph: BackendTravelGraph): BackendTravelGraph {
  if (!graph.extensions?.routeChoiceGroups?.length) return { ...graph, stages: orderedStages(graph) };
  const { stages, cityIds, pending } = activeRoute(graph);
  const stageIds = new Set(stages.map(stage => stage.id));
  return {
    ...graph,
    stages: pending ? orderedStages(graph) : stages,
    nodes: graph.nodes.filter(node => pending ? node.type === 'city' : cityIds.has(node.type === 'city' ? node.id : node.parentCityId)),
    edges: graph.edges.filter(edge => stageIds.has(edge.stageId)),
    selections: {
      ...graph.selections,
      transport: graph.selections.transport.filter(choice => stageIds.has(choice.stageId)),
      hotels: graph.selections.hotels.filter(choice => cityIds.has(choice.cityNodeId)),
    },
  };
}
