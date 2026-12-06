import { expect, it } from 'vitest';
import { getCardPaths } from './edgeRouting';

it('connects each half of a transport route to the card sides after it moves', () => {
  const [incoming, outgoing] = getCardPaths({ sourceX: 0, sourceY: 0, targetX: 400, targetY: 0,
    sourcePosition: 'right', targetPosition: 'left', cardX: 200, cardY: 300, cardWidth: 120 });
  expect(incoming).toContain('140,300');
  expect(outgoing.startsWith('M 260,300')).toBe(true);
  expect(outgoing.endsWith('400,0')).toBe(true);
});
