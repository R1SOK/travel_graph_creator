const LABEL_GAP = 16;
const NODE_CLEARANCE = 20;
export const DEFAULT_LABEL_HEIGHT = 48;

type RoutedLabel = {
  id: string;
  data?: { outerRoute?: { side: 'top' | 'bottom'; lane: number }; labelGroup?: string };
};

export function centeredLabelOffsets(edges: RoutedLabel[], heights: Record<string, number>) {
  const groups = new Map<string, RoutedLabel[]>();
  for (const edge of edges) {
    if (!edge.data?.labelGroup || edge.data.outerRoute) continue;
    const group = groups.get(edge.data.labelGroup) ?? [];
    group.push(edge);
    groups.set(edge.data.labelGroup, group);
  }
  const offsets: Record<string, number> = {};
  for (const group of groups.values()) {
    const sizes = group.map(edge => heights[edge.id] > 0 ? heights[edge.id] : DEFAULT_LABEL_HEIGHT);
    let cursor = -(sizes.reduce((total, size) => total + size, 0) + (group.length - 1) * LABEL_GAP) / 2;
    group.forEach((edge, index) => { offsets[edge.id] = cursor + sizes[index] / 2; cursor += sizes[index] + LABEL_GAP; });
  }
  return offsets;
}

// Distances are in graph coordinates, independent of viewport zoom.
export function layoutLabelLanes(edges: RoutedLabel[], heights: Record<string, number>) {
  const distances: Record<string, number> = {};
  const margins = { top: 0, bottom: 0 };
  for (const side of ['top', 'bottom'] as const) {
    const labels = edges.filter(edge => edge.data?.outerRoute?.side === side)
      .sort((left, right) => left.data!.outerRoute!.lane - right.data!.outerRoute!.lane);
    let cursor = NODE_CLEARANCE;
    for (const label of labels) {
      const measured = heights[label.id];
      const height = Number.isFinite(measured) && measured > 0 ? measured : DEFAULT_LABEL_HEIGHT;
      distances[label.id] = cursor + height / 2;
      cursor += height + LABEL_GAP;
    }
    if (labels.length) margins[side] = cursor - LABEL_GAP + NODE_CLEARANCE;
  }
  return { distances, margins };
}
