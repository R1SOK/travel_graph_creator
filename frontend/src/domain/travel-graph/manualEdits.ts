import type { BackendCityNode, BackendStage, BackendTravelGraph, RouteChoiceGroup } from './backendGraph';

export type ManualGraphEdits = {
  deletedCities: Array<{ id: string; name: string; country?: string | null; byIdOnly?: boolean }>;
  addedStages: Array<{ stage: BackendStage; from: BackendCityNode; to: BackendCityNode }>;
  confirmedCityIds: string[];
  confirmedCities: BackendCityNode[];
  confirmedStages: Array<{ cityId: string; stage: BackendStage; from: BackendCityNode; to: BackendCityNode }>;
};

type DraftNode = { id: string; name?: string; country?: string | null; [key: string]: unknown };
type DraftStage = { id: string; fromCityNodeId: string; toCityNodeId: string; [key: string]: unknown };
type PlanningDraft = { nodes?: DraftNode[]; stages?: DraftStage[]; routeChoiceGroups?: RouteChoiceGroup[]; [key: string]: unknown };

export function manualEdits(graph: BackendTravelGraph): ManualGraphEdits {
  const value = graph.extensions?.manualEdits as Partial<ManualGraphEdits> | undefined;
  return { deletedCities: Array.isArray(value?.deletedCities) ? value.deletedCities : [], addedStages: Array.isArray(value?.addedStages) ? value.addedStages : [], confirmedCityIds: Array.isArray(value?.confirmedCityIds) ? value.confirmedCityIds : [], confirmedCities: Array.isArray(value?.confirmedCities) ? value.confirmedCities : [], confirmedStages: Array.isArray(value?.confirmedStages) ? value.confirmedStages : [] };
}
const normalize = (value?: string | null) => (value ?? '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
function samePlace(left: { name?: string; country?: string | null }, right: { name?: string; country?: string | null }) {
  return normalize(left.name) === normalize(right.name) && (!left.country || !right.country || normalize(left.country) === normalize(right.country));
}
function makeStage(from: BackendCityNode, to: BackendCityNode, order: number, departureDate: string | null | undefined, id: string): BackendStage {
  return { id, fromCityNodeId: from.id, toCityNodeId: to.id, order, departureDate: departureDate || null, label: `${from.name} — ${to.name}`, required: true,
    extensions: { transportIntents: [{ id: `${id}:transport`, mode: 'other', enabled: true, desiredOptions: 3, optimizeFor: 'balanced', directOnly: null, priceMax: null, originPointHint: null, destinationPointHint: null, carrierHints: [], serviceClassHint: null, notes: '' }] } };
}
function newId() { return `manual:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.floor(Math.random() * 1000000)}`}`; }
function syncDraft(graph: BackendTravelGraph): BackendTravelGraph {
  const raw = graph.extensions?.planningDraft;
  if (!raw || typeof raw !== 'object') return graph;
  const draft = raw as PlanningDraft;
  if (!Array.isArray(draft.nodes) || !Array.isArray(draft.stages)) return graph;
  const cities = graph.nodes.filter((node): node is BackendCityNode => node.type === 'city');
  const cityIds = new Set(cities.map(city => city.id));
  const stages = new Map(graph.stages.map(stage => [stage.id, stage]));
  const draftNodes = draft.nodes.filter(node => cityIds.has(node.id));
  const draftStages = draft.stages.filter(stage => stages.has(stage.id) && cityIds.has(stage.fromCityNodeId) && cityIds.has(stage.toCityNodeId));
  const existingStageIds = new Set(draftStages.map(stage => stage.id));
  const pinnedStageIds = new Set([...manualEdits(graph).addedStages, ...manualEdits(graph).confirmedStages].map(item => item.stage.id));
  for (const stage of graph.stages) {
    if (!existingStageIds.has(stage.id) && (stage.id.startsWith('manual:') || pinnedStageIds.has(stage.id))) {
      draftStages.push({ id: stage.id, fromCityNodeId: stage.fromCityNodeId, toCityNodeId: stage.toCityNodeId, orderHint: stage.order, departureDate: stage.departureDate ?? null, label: stage.label ?? '', required: stage.required ?? true, transportIntents: stage.extensions?.transportIntents ?? [] });
    }
  }
  const draftStageIds = new Set(draftStages.map(stage => stage.id));
  const groups = (draft.routeChoiceGroups ?? []).map(group => ({ ...group, options: (group.options ?? []).filter(option => (option.stageIds ?? []).length > 0 && (option.stageIds ?? []).every(id => draftStageIds.has(id))) })).filter(group => group.options.length >= 2);
  const tripIntent = draft.tripIntent && typeof draft.tripIntent === 'object' ? { ...draft.tripIntent as Record<string, unknown> } : undefined;
  const origins = new Set(cities.filter(city => city.extensions?.role === 'origin').map(city => city.id));
  if (tripIntent?.tripType === 'round_trip' && origins.size && !draftStages.some(stage => origins.has(stage.toCityNodeId))) tripIntent.tripType = draftStages.length > 1 ? 'multi_city' : 'one_way';
  return { ...graph, extensions: { ...graph.extensions, planningDraft: { ...draft, ...(tripIntent ? { tripIntent } : {}), nodes: draftNodes, stages: draftStages, routeChoiceGroups: groups } } };
}

/** Apply explicit edits to an incoming model snapshot, including responses started before the edit. */
export function reconcileManualEdits(incoming: BackendTravelGraph, current?: BackendTravelGraph): BackendTravelGraph {
  if (!current || incoming.graphId !== current.graphId) return incoming;
  const edits = manualEdits(current);
  if (!edits.deletedCities.length && !edits.addedStages.length && !edits.confirmedCityIds.length && !edits.confirmedStages.length) return incoming;
  const pinnedStages = [...edits.addedStages, ...edits.confirmedStages];
  const currentCities = current.nodes.filter((node): node is BackendCityNode => node.type === 'city');
  const deletedIds = new Set(edits.deletedCities.map(city => city.id));
  const distinctVisits = currentCities.filter(city => !deletedIds.has(city.id));
  // Match a model-generated replacement by name only when there is no other known visit to that place.
  const unambiguousRemovals = edits.deletedCities.filter(city => !city.byIdOnly && !distinctVisits.some(visit => samePlace(city, visit)));
  const isDeleted = (city: BackendCityNode) => deletedIds.has(city.id) || unambiguousRemovals.some(removed => samePlace(city, removed));
  let nodes = incoming.nodes.filter(node => node.type === 'city' ? !isDeleted(node) : !deletedIds.has(node.parentCityId));
  for (const city of [...edits.confirmedCities, ...pinnedStages.flatMap(pinned => [pinned.from, pinned.to])]) {
    if (isDeleted(city)) continue;
    const existing = nodes.find(node => node.id === city.id);
    if (!existing) nodes = [...nodes, currentCities.find(item => item.id === city.id) ?? city];
    else if (existing.type !== 'city' || normalize(existing.name) !== normalize(city.name)) nodes = [...nodes.filter(node => node.id !== city.id), currentCities.find(item => item.id === city.id) ?? city];
  }
  const cityIds = new Set(nodes.filter(node => node.type === 'city').map(node => node.id));
  nodes = nodes.filter(node => node.type === 'city' || cityIds.has(node.parentCityId));
  let stages = incoming.stages.filter(stage => cityIds.has(stage.fromCityNodeId) && cityIds.has(stage.toCityNodeId));
  for (const pinned of pinnedStages) {
    const stage = pinned.stage;
    if (!cityIds.has(stage.fromCityNodeId) || !cityIds.has(stage.toCityNodeId)) continue;
    const same = stages.find(item => item.fromCityNodeId === stage.fromCityNodeId && item.toCityNodeId === stage.toCityNodeId);
    if (!same) stages = [...stages, stage];
  }
  const stageIds = new Set(stages.map(stage => stage.id));
  const nodeIds = new Set(nodes.map(node => node.id));
  const edges = incoming.edges.filter(edge => stageIds.has(edge.stageId) && nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId));
  const edgeIds = new Set(edges.map(edge => edge.id));
  const hotels = incoming.selections.hotels.filter(choice => cityIds.has(choice.cityNodeId) && nodeIds.has(choice.hotelNodeId));
  const transport = incoming.selections.transport.filter(choice => stageIds.has(choice.stageId) && edgeIds.has(choice.edgeId));
  const ext = incoming.extensions;
  const keepKeys = <T,>(record: Record<string, T> | undefined, valid: Set<string>) => record && Object.fromEntries(Object.entries(record).filter(([id]) => valid.has(id)));
  const incomingDraft = incoming.extensions?.planningDraft as PlanningDraft | undefined;
  const currentDraft = current.extensions?.planningDraft as PlanningDraft | undefined;
  const draftNodes = Array.isArray(incomingDraft?.nodes) ? [...incomingDraft.nodes] : undefined;
  if (draftNodes && Array.isArray(currentDraft?.nodes)) {
    for (const city of nodes) {
      if (city.type !== 'city' || draftNodes.some(item => item.id === city.id)) continue;
      const previous = currentDraft.nodes.find(item => item.id === city.id);
      if (previous) draftNodes.push(previous);
    }
  }
  const planningDraft = incomingDraft && draftNodes ? { ...incomingDraft, nodes: draftNodes } : incomingDraft;
  return syncDraft({ ...incoming, nodes, stages, edges, selections: { ...incoming.selections, transport, hotels }, extensions: { ...ext, manualEdits: edits,
    ...(ext?.rejectedTransportOptions ? { rejectedTransportOptions: ext.rejectedTransportOptions.filter(item => stageIds.has(item.stageId)) } : {}),
    ...(ext?.visibleTransportOptions ? { visibleTransportOptions: keepKeys(ext.visibleTransportOptions, stageIds) } : {}),
    ...(ext?.aviasalesPrices ? { aviasalesPrices: keepKeys(ext.aviasalesPrices, stageIds) } : {}),
    ...(ext?.hotelSearchPages ? { hotelSearchPages: keepKeys(ext.hotelSearchPages, cityIds) } : {}),
    ...(planningDraft ? { planningDraft } : {}) } });
}

export function removeCity(graph: BackendTravelGraph, cityId: string): BackendTravelGraph {
  const city = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === cityId);
  if (!city) return graph;
  const edits = manualEdits(graph);
  const incoming = graph.stages.filter(stage => stage.toCityNodeId === cityId);
  const outgoing = graph.stages.filter(stage => stage.fromCityNodeId === cityId);
  const addedStages = edits.addedStages.filter(item => item.stage.fromCityNodeId !== cityId && item.stage.toCityNodeId !== cityId);
  if (incoming.length === 1 && outgoing.length === 1 && incoming[0].fromCityNodeId !== outgoing[0].toCityNodeId) {
    const from = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === incoming[0].fromCityNodeId);
    const to = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === outgoing[0].toCityNodeId);
    if (from && to && !graph.stages.some(stage => stage.fromCityNodeId === from.id && stage.toCityNodeId === to.id)) {
      addedStages.push({ from, to, stage: makeStage(from, to, incoming[0].order, incoming[0].departureDate ?? from.visit?.departOn, newId()) });
    }
  }
  const byIdOnly = graph.nodes.some(node => node.type === 'city' && node.id !== cityId && samePlace(node, city));
  const nextEdits: ManualGraphEdits = { deletedCities: [...edits.deletedCities.filter(item => item.id !== cityId), { id: city.id, name: city.name, country: city.country, ...(byIdOnly ? { byIdOnly } : {}) }], addedStages, confirmedCityIds: edits.confirmedCityIds.filter(id => id !== cityId), confirmedCities: edits.confirmedCities.filter(item => item.id !== cityId), confirmedStages: edits.confirmedStages.filter(item => item.cityId !== cityId && item.from.id !== cityId && item.to.id !== cityId) };
  return reconcileManualEdits(graph, { ...graph, extensions: { ...graph.extensions, manualEdits: nextEdits } });
}

export function addCityConnection(graph: BackendTravelGraph, fromId: string, toId: string): BackendTravelGraph {
  const from = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === fromId);
  const to = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === toId);
  if (!from || !to || fromId === toId || graph.stages.some(stage => stage.fromCityNodeId === fromId && stage.toCityNodeId === toId)) return graph;
  const edits = manualEdits(graph);
  const stage = makeStage(from, to, Math.min(200, Math.max(-1, ...graph.stages.map(item => item.order)) + 1), from.visit?.departOn, newId());
  return reconcileManualEdits(graph, { ...graph, extensions: { ...graph.extensions, manualEdits: { ...edits, addedStages: [...edits.addedStages, { stage, from, to }] } } });
}

export function setCityConfirmed(graph: BackendTravelGraph, cityId: string, confirmed: boolean): BackendTravelGraph {
  const city = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === cityId);
  if (!city) return graph;
  const edits = manualEdits(graph);
  const confirmedCityIds = edits.confirmedCityIds.filter(id => id !== cityId);
  if (confirmed) confirmedCityIds.push(cityId);
  const confirmedCities = edits.confirmedCities.filter(item => item.id !== cityId);
  if (confirmed) confirmedCities.push(city);
  const confirmedStages = edits.confirmedStages.filter(item => item.cityId !== cityId);
  if (confirmed) {
    for (const stage of graph.stages.filter(item => item.fromCityNodeId === cityId || item.toCityNodeId === cityId)) {
      const from = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === stage.fromCityNodeId);
      const to = graph.nodes.find((node): node is BackendCityNode => node.type === 'city' && node.id === stage.toCityNodeId);
      if (from && to) confirmedStages.push({ cityId, stage, from, to });
    }
  }
  return { ...graph, extensions: { ...graph.extensions, manualEdits: { ...edits, confirmedCityIds, confirmedCities, confirmedStages } } };
}

/** Preserve explicit ticket/hotel decisions made while an older chat request was in flight. */
export function reconcileConcurrentDecisions(incoming: BackendTravelGraph, current?: BackendTravelGraph, requested?: BackendTravelGraph): BackendTravelGraph {
  if (!current || !requested || current.graphId !== incoming.graphId || requested.graphId !== current.graphId || current === requested) return incoming;
  let edges = incoming.edges;
  let transport = incoming.selections.transport;
  let rejected = incoming.extensions?.rejectedTransportOptions ?? [];
  const currentRejected = current.extensions?.rejectedTransportOptions ?? [];
  const requestedRejected = requested.extensions?.rejectedTransportOptions ?? [];
  const stageIds = new Set(current.stages.map(stage => stage.id));
  for (const stageId of stageIds) {
    const now = current.selections.transport.filter(item => item.stageId === stageId);
    const before = requested.selections.transport.filter(item => item.stageId === stageId);
    const nowRejected = currentRejected.filter(item => item.stageId === stageId);
    const beforeRejected = requestedRejected.filter(item => item.stageId === stageId);
    if (JSON.stringify(now) === JSON.stringify(before) && JSON.stringify(nowRejected) === JSON.stringify(beforeRejected)) continue;
    const oldStage = current.stages.find(stage => stage.id === stageId);
    const newStage = incoming.stages.find(stage => stage.id === stageId);
    if (!oldStage || !newStage || oldStage.fromCityNodeId !== newStage.fromCityNodeId || oldStage.toCityNodeId !== newStage.toCityNodeId || oldStage.departureDate !== newStage.departureDate) continue;
    edges = [...edges.filter(edge => edge.stageId !== stageId), ...current.edges.filter(edge => edge.stageId === stageId)];
    transport = [...transport.filter(item => item.stageId !== stageId), ...now];
    rejected = [...rejected.filter(item => item.stageId !== stageId), ...nowRejected];
  }
  let nodes = incoming.nodes;
  let hotels = incoming.selections.hotels;
  const cityIds = new Set(current.nodes.filter(node => node.type === 'city').map(node => node.id));
  for (const cityId of cityIds) {
    const now = current.selections.hotels.filter(item => item.cityNodeId === cityId);
    const before = requested.selections.hotels.filter(item => item.cityNodeId === cityId);
    if (JSON.stringify(now) === JSON.stringify(before)) continue;
    const currentCity = current.nodes.find(node => node.type === 'city' && node.id === cityId);
    const incomingCity = incoming.nodes.find(node => node.type === 'city' && node.id === cityId);
    if (!currentCity || !incomingCity || currentCity.type !== 'city' || incomingCity.type !== 'city' || JSON.stringify(currentCity.visit) !== JSON.stringify(incomingCity.visit)) continue;
    nodes = [...nodes.filter(node => node.type !== 'hotel' || node.parentCityId !== cityId), ...current.nodes.filter(node => node.type === 'hotel' && node.parentCityId === cityId)];
    hotels = [...hotels.filter(item => item.cityNodeId !== cityId), ...now];
  }
  return { ...incoming, nodes, edges, selections: { ...incoming.selections, transport, hotels }, extensions: { ...incoming.extensions, rejectedTransportOptions: rejected } };
}

export function releaseDeletedCitiesForRequest(graph: BackendTravelGraph, message: string): BackendTravelGraph {
  const text = normalize(message);
  if (!/(добав|верн|верни|включ|восстанов)/.test(text) || /не\s+(добав|возвращ|верн|включ)/.test(text)) return graph;
  const edits = manualEdits(graph);
  const deletedCities = edits.deletedCities.filter(city => !text.includes(normalize(city.name)));
  return deletedCities.length === edits.deletedCities.length ? graph : { ...graph, extensions: { ...graph.extensions, manualEdits: { ...edits, deletedCities } } };
}
