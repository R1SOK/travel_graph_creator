import type { Node } from '@xyflow/react';

import type { TravelNodeData } from './types';

export function mergeGraphNodes(
  current: Node<TravelNodeData>[],
  incoming: Node<TravelNodeData>[],
  pinnedIds?: Set<string>,
): Node<TravelNodeData>[] {
  const previous = new Map(current.map(node => [node.id, node]));

  return incoming.map(node => ({
    ...previous.get(node.id),
    ...node,
    position: pinnedIds && !pinnedIds.has(node.id) ? node.position : previous.get(node.id)?.position ?? node.position,
  }));
}
