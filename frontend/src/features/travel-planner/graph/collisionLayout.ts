export type Rect = { x: number; y: number; width: number; height: number };
export type LabelRect = Rect & { id: string; dragging?: boolean };
const GAP = 18;

export function overlaps(a: Rect, b: Rect, gap = GAP): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x
    && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

// Keep the horizontal relationship to the route; search all obstacle boundaries
// vertically so even a dense group gets a collision-free, deterministic slot.
export function findFreePosition(rect: Rect, obstacles: Rect[]): Rect {
  const relevant = obstacles.filter(other => rect.x < other.x + other.width + GAP && rect.x + rect.width + GAP > other.x);
  const candidates = [rect.y, ...relevant.flatMap(other => [other.y - rect.height - GAP, other.y + other.height + GAP])];
  candidates.sort((a, b) => Math.abs(a - rect.y) - Math.abs(b - rect.y) || a - b);
  const y = candidates.find(value => relevant.every(other => !overlaps({ ...rect, y: value }, other))) ?? rect.y;
  return { ...rect, y };
}

export function placeLabels(labels: LabelRect[], obstacles: Rect[]): Record<string, { x: number; y: number }> {
  const occupied = [...obstacles];
  const positions: Record<string, { x: number; y: number }> = {};
  const ordered = [...labels].sort((a, b) => Number(Boolean(b.dragging)) - Number(Boolean(a.dragging)) || a.y - b.y || a.id.localeCompare(b.id));
  for (const label of ordered) {
    const placed = findFreePosition(label, occupied);
    occupied.push(placed);
    positions[label.id] = { x: placed.x + placed.width / 2, y: placed.y + placed.height / 2 };
  }
  return positions;
}
