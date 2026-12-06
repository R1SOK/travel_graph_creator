import { describe, expect, it } from 'vitest';
import { findFreePosition, overlaps, placeLabels, type LabelRect, type Rect } from './collisionLayout';

describe('physical graph cards', () => {
  it('keeps transport cards apart from cities, airports and each other', () => {
    const nodes: Rect[] = [
      { x: 0, y: 0, width: 158, height: 160 },
      { x: 360, y: -90, width: 158, height: 220 },
      { x: 360, y: 150, width: 158, height: 220 },
      { x: 720, y: 0, width: 158, height: 160 },
    ];
    const labels: LabelRect[] = Array.from({ length: 8 }, (_, index) => ({
      id: `${index}`, x: index < 4 ? 115 : 420, y: (index % 4) * 55 - 40, width: 190, height: 72,
    }));
    const positions = placeLabels(labels, nodes);
    const placed = labels.map(label => ({ ...label, x: positions[label.id].x - label.width / 2, y: positions[label.id].y - label.height / 2 }));
    for (let i = 0; i < placed.length; i++) {
      expect(nodes.some(node => overlaps(placed[i], node))).toBe(false);
      expect(placed.slice(i + 1).some(other => overlaps(placed[i], other))).toBe(false);
    }
  });
  it('keeps a dragged card at its requested position and moves other cards away', () => {
    const labels = [{ id: 'a', x: 0, y: 0, width: 160, height: 70 }, { id: 'b', x: 0, y: 0, width: 160, height: 70, dragging: true }];
    const result = placeLabels(labels, []);
    expect(result.b).toEqual({ x: 80, y: 35 });
    expect(Math.abs(result.a.y - result.b.y)).toBeGreaterThanOrEqual(88);
  });
  it('finds space for a measured node beneath or above obstacles', () => {
    const desired = { x: 0, y: 90, width: 160, height: 200 };
    const obstacles = [{ x: 0, y: 0, width: 160, height: 160 }, { x: 0, y: 300, width: 160, height: 160 }];
    const placed = findFreePosition(desired, obstacles);
    expect(obstacles.some(node => overlaps(placed, node))).toBe(false);
  });
});
