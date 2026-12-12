import type { BackendTransportEdge, BackendTransportOption, BackendTravelGraph } from './backendGraph';

import { vibeFlight } from './vibe';

type Offer = { edge: BackendTransportEdge; option: BackendTransportOption };
export function curatedOffers(graph: BackendTravelGraph, stageId: string): { visible: Offer[]; labels: Record<string, string[]>; remaining: Offer[] } {
  const rejected = new Set((graph.extensions?.rejectedTransportOptions ?? []).filter(x => x.stageId === stageId).map(x => `${x.edgeId}:${x.optionId}`));
  const all = graph.edges.filter(edge => edge.stageId === stageId && edge.availability !== 'unavailable').flatMap(edge => edge.options.map(option => ({ edge, option }))).filter(x => !rejected.has(`${x.edge.id}:${x.option.id}`));
  const key = (x: Offer) => `${x.edge.id}:${x.option.id}`;
  const price = (x: Offer) => x.option.price && x.option.price.amount > 0 && Number.isFinite(x.option.price.amount) ? x.option.price.amount : Infinity;
  const duration = (x: Offer) => x.option.durationMin > 0 ? x.option.durationMin : Infinity;
  const by = (items: Offer[], fn: (x: Offer) => number) => [...items].sort((a, b) => fn(a) - fn(b) || a.option.rank - b.option.rank)[0];
  const direct = all.filter(x => x.edge.mode === 'avia' && x.option.extensions?.segmentDetailsAvailable !== false && x.option.segments?.length === 1);
  const minPrice = Math.min(...all.map(price)); const minDuration = Math.min(...all.map(duration));
  const candidates: [string, Offer | undefined][] = [
    ['Самый дешёвый', by(all.filter(x => Number.isFinite(price(x))), price)], ['Самый быстрый', by(all, duration)], ['Прямой', by(direct, price)],
    ['Удобный', by(all.filter(x => Number.isFinite(price(x)) && Number.isFinite(duration(x))), x => price(x) / (minPrice || 1) + duration(x) / (minDuration || 1))],
  ];
  const match = by(direct.filter(x => vibeFlight(graph, stageId, x.option)), price);
  if (match) candidates.unshift([vibeFlight(graph, stageId, match.option)!, match]);
  const labels: Record<string, string[]> = {}; const chosen = new Map<string, Offer>();
  for (const [label, offer] of candidates) if (offer) { const id = key(offer); chosen.set(id, offer); (labels[id] ??= []).push(label); }
  if (all.length <= 4) for (const offer of all) chosen.set(key(offer), offer);
  const stored = graph.extensions?.visibleTransportOptions?.[stageId] ?? [];
  for (const offer of all) if (stored.includes(key(offer))) chosen.set(key(offer), offer);
  const selected = graph.selections.transport.find(x => x.stageId === stageId);
  if (selected) for (const offer of all) if (offer.edge.id === selected.edgeId && offer.option.id === selected.optionId) chosen.set(key(offer), offer);
  return { visible: [...chosen.values()], labels, remaining: all.filter(x => !chosen.has(key(x))) };
}

export function moreOffers(graph: BackendTravelGraph, stageId: string, similar?: { edgeId: string; optionId: string }): string[] {
  const { visible, remaining } = curatedOffers(graph, stageId);
  const selected = similar && visible.find(x => x.edge.id === similar.edgeId && x.option.id === similar.optionId);
  const candidates = selected ? remaining.filter(x => x.edge.mode === selected.edge.mode && ((x.option.segments?.length ?? 0) === (selected.option.segments?.length ?? 0))) : remaining;
  return [...visible, ...candidates.slice(0, 4)].map(x => `${x.edge.id}:${x.option.id}`);
}
