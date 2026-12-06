import type { Edge, Node } from '@xyflow/react';
import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

export function introSchedule(nodes: Node<TravelNodeData>[], edges: Edge<TransportEdgeData>[]) {
  const nodeDelays = new Map<string, number>();
  const edgeDelays = new Map<string, number>();
  const positions = new Map(nodes.map(node => [node.id, node.position.x]));
  const groups = new Map<string, Edge<TransportEdgeData>[]>();
  for (const edge of edges) {
    if (!edge.data?.stageId) continue;
    const group = groups.get(edge.data.stageId) ?? [];
    group.push(edge);
    groups.set(edge.data.stageId, group);
  }
  const ordered = [...groups.values()].sort((a, b) => (positions.get(a[0].source) ?? 0) - (positions.get(b[0].source) ?? 0));
  let cursor = 180;
  for (const group of ordered) {
    // Keep large result sets sequential without making users wait minutes.
    const step = Math.min(230, Math.max(8, 2400 / group.length));
    const branches = new Map<number, Edge<TransportEdgeData>[]>();
    for (const edge of group) {
      const index = edge.data?.branchIndex ?? 0;
      branches.set(index, [...(branches.get(index) ?? []), edge]);
    }
    for (const [, branch] of [...branches.entries()].sort(([a], [b]) => a - b)) {
      for (const edge of branch.sort((a, b) => (a.data?.segmentIndex ?? 0) - (b.data?.segmentIndex ?? 0))) {
        edgeDelays.set(edge.id, cursor);
        const source = nodes.find(node => node.id === edge.source);
        if (source && !nodeDelays.has(source.id)) nodeDelays.set(source.id, Math.max(0, cursor - 180));
        if (nodes.find(node => node.id === edge.target)?.data.kind === 'airport') nodeDelays.set(edge.target, cursor + 250);
        cursor += step;
      }
      cursor += Math.min(80, step / 3);
    }
    for (const edge of group) {
      if (nodes.find(node => node.id === edge.target)?.data.kind !== 'airport') nodeDelays.set(edge.target, cursor + 80);
    }
    cursor += 240;
  }
  for (const node of nodes) if (!nodeDelays.has(node.id)) nodeDelays.set(node.id, node.data.kind === 'hotel' ? 100 : 0);
  return { nodeDelays, edgeDelays };
}
