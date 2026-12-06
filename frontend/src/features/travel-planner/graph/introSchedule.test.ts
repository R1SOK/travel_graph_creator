import { expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';
import { introSchedule } from './introSchedule';

it('reveals alternatives in order before moving to the next stage', () => {
  const nodes = ['a', 'b', 'c'].map((id, index) => ({ id, position: { x: index * 400, y: 0 }, data: { title: id, kind: 'city', status: 'candidate' } })) as Node<TravelNodeData>[];
  const edge = (id: string, stageId: string, branchIndex: number, source: string, target: string): Edge<TransportEdgeData> => ({ id, source, target, data: { label: id, status: 'candidate', stageId, branchIndex } });
  const result = introSchedule(nodes, [edge('next', 's2', 0, 'b', 'c'), edge('two', 's1', 1, 'a', 'b'), edge('one', 's1', 0, 'a', 'b')]);
  expect(result.edgeDelays.get('one')!).toBeLessThan(result.edgeDelays.get('two')!);
  expect(result.edgeDelays.get('two')!).toBeLessThan(result.nodeDelays.get('b')!);
  expect(result.nodeDelays.get('b')!).toBeLessThan(result.edgeDelays.get('next')!);
  expect(result.edgeDelays.get('next')!).toBeLessThan(result.nodeDelays.get('c')!);
});
