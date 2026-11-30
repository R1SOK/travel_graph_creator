export const OUTER_ROUTE_GAP = 32;
export const OUTER_LANE_GAP = 64;

export function getCardPaths({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, cardX, cardY, cardWidth }: {
  sourceX: number; sourceY: number; targetX: number; targetY: number;
  sourcePosition: 'left' | 'right' | 'top' | 'bottom'; targetPosition: 'left' | 'right' | 'top' | 'bottom';
  cardX: number; cardY: number; cardWidth: number;
}): [string, string] {
  const directions = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
  const source = directions[sourcePosition];
  const target = directions[targetPosition];
  const sourceSide = sourceX <= cardX ? -1 : 1;
  const targetSide = targetX <= cardX ? -1 : 1;
  const start = cardX + sourceSide * cardWidth / 2;
  const end = cardX + targetSide * cardWidth / 2;
  const sourceReach = Math.max(40, Math.min(160, Math.abs(start - sourceX) * .55));
  const targetReach = Math.max(40, Math.min(160, Math.abs(targetX - end) * .55));
  return [
    `M ${sourceX},${sourceY} C ${sourceX + source[0] * sourceReach},${sourceY + source[1] * sourceReach} ${start + sourceSide * sourceReach},${cardY} ${start},${cardY}`,
    `M ${end},${cardY} C ${end + targetSide * targetReach},${cardY} ${targetX + target[0] * targetReach},${targetY + target[1] * targetReach} ${targetX},${targetY}`,
  ];
}

// Leave and enter each card horizontally while keeping the label on an exterior rail.
export function getOuterRoutePath({
  sourceX, sourceY, targetX, targetY, railY, waypointX, sourcePosition = 'right', targetPosition = 'left',
}: {
  sourceX: number; sourceY: number; targetX: number; targetY: number; railY: number; waypointX?: number;
  sourcePosition?: 'left' | 'right' | 'top' | 'bottom'; targetPosition?: 'left' | 'right' | 'top' | 'bottom';
}): [string, number, number] {
  const centerX = waypointX ?? (sourceX + targetX) / 2;
  const quarter = (targetX - sourceX) / 4;
  const reach = 40;
  const sourceDirection = sourcePosition === 'left' ? -1 : 1;
  const targetDirection = targetPosition === 'left' ? -1 : 1;
  return [
    `M ${sourceX},${sourceY} C ${sourceX + sourceDirection * reach},${sourceY} ${centerX - quarter},${railY} ${centerX},${railY} C ${centerX + quarter},${railY} ${targetX + targetDirection * reach},${targetY} ${targetX},${targetY}`,
    centerX,
    railY,
  ];
}

// Keep a manually positioned flight on the line by using it as a waypoint.
export function getWaypointPath({ sourceX, sourceY, targetX, targetY, waypointX, waypointY, sourcePosition = 'right', targetPosition = 'left' }: {
  sourceX: number; sourceY: number; targetX: number; targetY: number;
  waypointX: number; waypointY: number;
  sourcePosition?: 'left' | 'right' | 'top' | 'bottom';
  targetPosition?: 'left' | 'right' | 'top' | 'bottom';
}): string {
  const reach = Math.max(24, Math.abs(targetX - sourceX) / 4);
  const direction = targetX >= sourceX ? 1 : -1;
  const directions = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
  const source = directions[sourcePosition];
  const target = directions[targetPosition];
  return `M ${sourceX},${sourceY} C ${sourceX + source[0] * reach},${sourceY + source[1] * reach} ${waypointX - direction * reach},${waypointY} ${waypointX},${waypointY} C ${waypointX + direction * reach},${waypointY} ${targetX + target[0] * reach},${targetY + target[1] * reach} ${targetX},${targetY}`;
}
