import type { Node } from '@xyflow/react';

import type { TravelNodeData } from './types';

export function mergeGraphNodes(
  current: Node<TravelNodeData>[],
  incoming: Node<TravelNodeData>[],
): Node<TravelNodeData>[] {
  const positions = new Map(current.map(node => [node.id, node.position]));

  return incoming.map(node => ({
    ...node,
    position: positions.get(node.id) ?? node.position,
  }));
}
