import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph } from './backendGraph';
import { applyTransportDecision, transportStatus } from './transportDecisions';

const first = { stageId: 'out', edgeId: 'flights', optionId: 'one' };
const second = { ...first, optionId: 'two' };
const back = { stageId: 'back', edgeId: 'back-flights', optionId: 'return' };
function graph(): BackendTravelGraph {
  const option = (id: string) => ({ id, rank: 1, price: { amount: 100, currency: 'RUB' }, durationMin: 60, departureAt: '', arrivalAt: '' });
  return { schemaVersion: '1', graphId: 'test', nodes: [], stages: [], edges: [
    { id: 'flights', stageId: 'out', type: 'transport', fromNodeId: 'a', toNodeId: 'b', mode: 'avia', availability: 'available', options: [option('one'), option('two')] },
    { id: 'back-flights', stageId: 'back', type: 'transport', fromNodeId: 'b', toNodeId: 'a', mode: 'avia', availability: 'available', options: [option('return')] },
  ], selections: { transport: [], hotels: [] } };
}

describe('transport decisions', () => {
  it('confirms one ticket per stage and leaves alternatives visible', () => {
    let result = applyTransportDecision(graph(), first, 'confirm');
    result = applyTransportDecision(result, back, 'confirm');
    result = applyTransportDecision(result, second, 'confirm');
    expect(result.selections.transport).toEqual([back, second]);
    expect(transportStatus(result, first)).toBe('alternative');
    expect(transportStatus(result, second)).toBe('selected');
    expect(result.edges[0].options).toHaveLength(2);
  });
  it('rejecting the confirmed ticket clears its selection and can be undone', () => {
    let result = applyTransportDecision(graph(), first, 'confirm');
    result = applyTransportDecision(result, first, 'reject');
    expect(result.selections.transport).toEqual([]);
    expect(transportStatus(result, first)).toBe('rejected');
    result = applyTransportDecision(result, first, 'reset');
    expect(transportStatus(result, first)).toBe('candidate');
  });
  it('confirming a rejected ticket removes its rejection and does not mutate the old graph', () => {
    const original = applyTransportDecision(graph(), first, 'reject');
    const result = applyTransportDecision(original, first, 'confirm');
    expect(transportStatus(result, first)).toBe('selected');
    expect(transportStatus(original, first)).toBe('rejected');
    expect(result.extensions?.rejectedTransportOptions).toEqual([]);
  });
  it('resetting a rejected alternative preserves the confirmed ticket', () => {
    let result = applyTransportDecision(graph(), first, 'confirm');
    result = applyTransportDecision(result, second, 'reject');
    result = applyTransportDecision(result, second, 'reset');
    expect(result.selections.transport).toEqual([first]);
    expect(transportStatus(result, second)).toBe('alternative');
  });
  it('does not confirm nonexistent or unavailable offers', () => {
    const original = graph();
    expect(applyTransportDecision(original, { ...first, optionId: 'missing' }, 'confirm')).toBe(original);
    original.edges[0].availability = 'unavailable';
    expect(applyTransportDecision(original, first, 'confirm')).toBe(original);
  });
});
