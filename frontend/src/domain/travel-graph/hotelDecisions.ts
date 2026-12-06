import type { BackendTravelGraph } from './backendGraph';

export type HotelChoice = { cityNodeId: string; hotelNodeId: string };

export function setHotelChoice(graph: BackendTravelGraph, choice: HotelChoice, selected: boolean): BackendTravelGraph {
  const exists = graph.nodes.some(node => node.type === 'hotel' && node.id === choice.hotelNodeId && node.parentCityId === choice.cityNodeId);
  if (!exists) return graph;
  if (!selected && !graph.selections.hotels.some(item => item.cityNodeId === choice.cityNodeId && item.hotelNodeId === choice.hotelNodeId)) return graph;
  const hotels = graph.selections.hotels.filter(item => item.cityNodeId !== choice.cityNodeId);
  if (selected) hotels.push(choice);
  return { ...graph, selections: { ...graph.selections, hotels } };
}
