import { BaseEdge, EdgeLabelRenderer, getBezierPath, useNodes, useReactFlow, type EdgeProps } from '@xyflow/react';
import { Check, Plane, Route, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import styled, { css, keyframes } from 'styled-components';

import { DecisionActions } from './DecisionActions';

import { getCardPaths, getOuterRoutePath, getWaypointPath, OUTER_LANE_GAP, OUTER_ROUTE_GAP } from './edgeRouting';

import type { TransportEdgeData } from '@/domain/travel-graph/types';

type TransportEdgeProps = EdgeProps & { data: TransportEdgeData };

function DirectionArrow({ path, color, fraction = 0.5 }: { path: string; color: string; fraction?: number }) {
  const pathRef = useRef<SVGPathElement>(null);
  const [point, setPoint] = useState<{ x: number; y: number; angle: number }>();
  useLayoutEffect(() => {
    const element = pathRef.current;
    if (!element) return;
    const length = element.getTotalLength();
    if (!length) { setPoint(undefined); return; }
    const distance = length * fraction;
    const position = element.getPointAtLength(distance);
    const before = element.getPointAtLength(Math.max(0, distance - 1));
    const after = element.getPointAtLength(Math.min(length, distance + 1));
    setPoint({ x: position.x, y: position.y, angle: Math.atan2(after.y - before.y, after.x - before.x) * 180 / Math.PI });
  }, [path, fraction]);
  return <>
    <path ref={pathRef} d={path} fill="none" stroke="none" aria-hidden="true" />
    {point && <path d="M -4 -3.5 L 0 0 L -4 3.5" transform={`translate(${point.x} ${point.y}) rotate(${point.angle})`} fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" aria-hidden="true" />}
  </>;
}

export function TransportEdge({ data, ...props }: TransportEdgeProps) {
  const nodes = useNodes();
  const labelRef = useRef<HTMLDivElement>(null);
  const [labelWidth, setLabelWidth] = useState(150);
  const reportHeight = data.onLabelMeasure;
  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!label || !reportHeight) return;
    const report = () => { reportHeight(props.id, Math.ceil(label.offsetHeight)); setLabelWidth(label.offsetWidth); };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(label);
    return () => observer.disconnect();
  }, [props.id, reportHeight]);
  const { screenToFlowPosition } = useReactFlow();
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ x: number; y: number; offset: typeof offset }>();
  const moved = useRef(false);
  const route = data.outerRoute;
  const top = Math.min(props.sourceY, props.targetY, ...nodes.filter(node => node.data.kind !== 'hotel').map(node => node.position.y));
  const bottom = Math.max(props.sourceY, props.targetY, ...nodes.filter(node => node.data.kind !== 'hotel').map(node => node.position.y + (node.measured?.height ?? 112)));
  const distance = data.outerDistance ?? OUTER_ROUTE_GAP + (route?.lane ?? 0) * OUTER_LANE_GAP;
  const railY = route?.side === 'top'
    ? top - distance
    : bottom + distance;
  const [defaultPath, labelX, labelY] = route ? getOuterRoutePath({
    sourceX: props.sourceX, sourceY: props.sourceY,
    targetX: props.targetX, targetY: props.targetY, railY, sourcePosition: props.sourcePosition, targetPosition: props.targetPosition,
  }) : getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  });
  const desiredX = labelX + offset.x;
  const desiredY = labelY + (data.labelOffset ?? 0) + offset.y;
  const cardX = data.collisionPosition?.x ?? desiredX;
  const cardY = data.collisionPosition?.y ?? desiredY;
  const previousCard = useRef<{ x: number; y: number; status: TransportEdgeData['status'] }>();
  useLayoutEffect(() => {
    const previous = previousCard.current;
    if (previous && previous.status !== 'selected' && data.status === 'selected') {
      setOffset({ x: previous.x - labelX, y: previous.y - labelY - (data.labelOffset ?? 0) });
    }
    previousCard.current = { x: cardX, y: cardY, status: data.status };
  }, [cardX, cardY, data.labelOffset, data.status, labelX, labelY]);
  const reportGeometry = data.onLabelGeometry;
  useLayoutEffect(() => {
    if (data.isHotel || !labelRef.current || !reportGeometry) return;
    const height = labelRef.current.offsetHeight;
    reportGeometry(props.id, { x: desiredX - labelWidth / 2, y: desiredY - height / 2, width: labelWidth, height, dragging });
  }, [data.isHotel, props.id, desiredX, desiredY, labelWidth, data.labelHeight, dragging, reportGeometry]);
  useLayoutEffect(() => () => { reportGeometry?.(props.id, undefined); }, [props.id, reportGeometry]);
  const path = route ? getOuterRoutePath({
    sourceX: props.sourceX, sourceY: props.sourceY,
    targetX: props.targetX, targetY: props.targetY,
    waypointX: cardX, railY: cardY, sourcePosition: props.sourcePosition, targetPosition: props.targetPosition,
  })[0] : (offset.x || offset.y) ? getWaypointPath({
    sourceX: props.sourceX, sourceY: props.sourceY,
    targetX: props.targetX, targetY: props.targetY,
    waypointX: cardX, waypointY: cardY,
    sourcePosition: props.sourcePosition, targetPosition: props.targetPosition,
  }) : defaultPath;
  const cardPaths = getCardPaths({ sourceX: props.sourceX, sourceY: props.sourceY, targetX: props.targetX, targetY: props.targetY,
    sourcePosition: props.sourcePosition, targetPosition: props.targetPosition, cardX, cardY, cardWidth: labelWidth });

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    gesture.current = { ...point, offset: { x: cardX - labelX, y: cardY - labelY - (data.labelOffset ?? 0) } };
    moved.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!gesture.current) return;
    event.stopPropagation();
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const dx = point.x - gesture.current.x;
    const dy = point.y - gesture.current.y;
    if (!moved.current && Math.hypot(dx, dy) < 3) return;
    moved.current = true;
    setDragging(true);
    setOffset({ x: gesture.current.offset.x + dx, y: gesture.current.offset.y + dy });
  };
  const endDrag = () => {
    gesture.current = undefined;
    setDragging(false);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 24 : 8;
    const directions: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
    };
    const direction = directions[event.key];
    if (direction) {
      event.preventDefault();
      event.stopPropagation();
      setOffset({ x: cardX - labelX + direction.x, y: cardY - labelY - (data.labelOffset ?? 0) + direction.y });
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      data.onSelect?.();
    }
  };
  const selected = data.status === 'selected';
  const rejected = data.status === 'rejected';
  const highlighted = Boolean(data.highlighted);
  const arrowColor = highlighted ? '#0756c9' : rejected ? '#a66f6f' : selected ? '#078456' : data.status === 'alternative' ? '#8393a8' : '#3983e8';
  const lineColor = highlighted ? '#146ff5' : rejected ? '#cfa7a7' : selected ? '#0eaf74' : data.status === 'alternative' ? '#b4c1d1' : '#8abfff';

  return (
    <>
      <AnimatedLines $introDelay={data.introDelayMs} $exiting={data.exiting} $highlighted={highlighted} data-route-highlighted={highlighted || undefined}>
      {data.isHotel ? <><BaseEdge path={path} style={{ ...props.style, stroke: selected ? '#0eaf74' : '#8abfff', strokeWidth: selected ? 2.5 : 2 }} /><DirectionArrow path={path} color={arrowColor} fraction={0.35} /></> : <>
        <BaseEdge path={cardPaths[0]} pathLength={rejected || props.style?.strokeDasharray ? undefined : 1} style={{ ...props.style, stroke: lineColor, strokeWidth: highlighted ? 3.5 : selected ? 2.5 : 2, strokeDasharray: rejected ? '4 5' : props.style?.strokeDasharray }} />
        <DirectionArrow path={cardPaths[0]} color={arrowColor} />
        <BaseEdge path={cardPaths[1]} pathLength={rejected || props.style?.strokeDasharray ? undefined : 1} style={{ ...props.style, stroke: lineColor, strokeWidth: highlighted ? 3.5 : selected ? 2.5 : 2, strokeDasharray: rejected ? '4 5' : props.style?.strokeDasharray }} />
        <DirectionArrow path={cardPaths[1]} color={arrowColor} />
      </>}
      </AnimatedLines>
      {!data.isHotel && <EdgeLabelRenderer>
        <EdgeShell ref={labelRef} className="nodrag nopan" data-transport-label data-preview={data.isPreview || undefined} $exiting={data.exiting} style={{ transform: `translate(-50%, -50%) translate(${cardX}px, ${cardY}px)`, zIndex: highlighted ? 5 : undefined }}>
        <EdgeCard
          $needsDate={Boolean(data.needsDate)}
          $rejected={rejected}
          $muted={data.status === 'alternative' || data.status === 'unavailable'}
          $selected={selected}
          $highlighted={highlighted}
          $dragging={dragging}
          $introDelay={data.introDelayMs}
          role="button"
          tabIndex={data.exiting ? -1 : 0}
          aria-hidden={data.exiting || undefined}
          aria-label={[data.label, data.from && data.to ? `${data.from} → ${data.to}` : '', data.needsDate ? 'Выбрать дату поездки' : ''].filter(Boolean).join(': ')}
          title="Перетащите карточку; нажмите, чтобы открыть детали"
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={handleKeyDown}
          className="nodrag nopan"
          onClick={event => {
            event.stopPropagation();
            if (!moved.current) data.onSelect?.();
          }}
        >
          {selected && <Check size={13} aria-label="Подтверждено" />}
          {rejected && <X size={13} aria-label="Отклонено" />}
          {data.mode === 'transfer' ? <Route size={13} /> : <Plane size={13} />}
          <span>{data.label}</span>
          {data.price && <b>{data.price}</b>}
          {(data.connectionSummary || data.duration || data.detail) && <small>{[data.connectionSummary, data.duration || data.detail].filter(Boolean).join(' · ')}</small>}
          {data.recommendation?.length && <Recommendation>{data.recommendation.join(' · ')}</Recommendation>}
        </EdgeCard>
        {data.choice && data.onFindSimilar && data.status !== 'selected' && !data.exiting && <SimilarButton className="nodrag nopan" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); data.onFindSimilar?.(data.choice!); }}>Искать похожие</SimilarButton>}
        {data.choice && data.onDecision && <HoverActions>
          <DecisionActions choice={data.choice} status={data.status} compact onDecision={data.onDecision} />
        </HoverActions>}
        </EdgeShell>
      </EdgeLabelRenderer>}
    </>
  );
}

const drawLine = keyframes`from { stroke-dasharray: 1; stroke-dashoffset: 1; } to { stroke-dasharray: 1; stroke-dashoffset: 0; }`;
const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;
const cardArrive = keyframes`
  0% { opacity: 0; transform: translateY(14px) scale(.9); filter: blur(5px); }
  65% { opacity: 1; transform: translateY(-3px) scale(1.035); filter: blur(0); }
  100% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
`;
const AnimatedLines = styled.g<{ $introDelay?: number; $exiting?: boolean; $highlighted: boolean }>`
  opacity: ${props => props.$exiting ? 0 : 1};
  pointer-events: ${props => props.$exiting ? 'none' : 'auto'};
  transition: opacity 320ms cubic-bezier(.4, 0, 1, 1);
  .react-flow__edge-path { filter: ${props => props.$highlighted ? 'drop-shadow(0 1px 3px #146ff566)' : 'none'}; transition: stroke 200ms cubic-bezier(.2, .8, .2, 1), stroke-width 200ms cubic-bezier(.2, .8, .2, 1), filter 200ms cubic-bezier(.2, .8, .2, 1); }
  ${props => props.$introDelay !== undefined && css`
    animation: ${fadeIn} 120ms linear ${props.$introDelay}ms backwards;
    .react-flow__edge-path[pathLength="1"] { animation: ${drawLine} 620ms cubic-bezier(.22, 1, .36, 1) ${props.$introDelay}ms backwards; }
  `}
  @media (prefers-reduced-motion: reduce) { &, .react-flow__edge-path { animation: none; transition: none; } }
`;
const datePulse = keyframes`0%, 100% { opacity: .35; transform: scale(1); } 50% { opacity: .85; transform: scale(1.055); }`;
const EdgeCard = styled.div<{ $needsDate: boolean; $selected: boolean; $highlighted: boolean; $dragging: boolean; $rejected: boolean; $muted: boolean; $introDelay?: number }>`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  width: 190px;
  align-items: center;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid ${props => props.$highlighted ? '#146ff5' : props.$rejected ? '#e6c3c3' : props.$selected ? '#9bdfc0' : props.$muted ? '#d6dde6' : '#c8defc'};
  border-radius: 9px;
  color: ${props => props.$highlighted ? '#0756c9' : props.$rejected ? '#9f6767' : props.$muted ? '#7d899b' : props.$selected ? '#078456' : '#146ff5'};
  background: ${props => props.$highlighted ? '#f0f7ff' : props.$selected ? '#eaf9f0' : '#fff'};
  box-shadow: ${props => props.$highlighted ? '0 0 0 3px #146ff52b, 0 7px 20px #146ff52b' : '0 5px 14px rgba(38, 61, 93, 0.1)'};
  font-size: 10px;
  font-weight: 700;
  pointer-events: all;
  cursor: ${props => props.$dragging ? 'grabbing' : 'grab'};
  touch-action: none;
  user-select: none;
  transition: background-color 380ms cubic-bezier(.2, .8, .2, 1), border-color 380ms cubic-bezier(.2, .8, .2, 1), color 380ms cubic-bezier(.2, .8, .2, 1), box-shadow 380ms cubic-bezier(.2, .8, .2, 1);
  ${props => props.$introDelay !== undefined && css`animation: ${cardArrive} 560ms cubic-bezier(.16, 1, .3, 1) ${props.$introDelay + 190}ms backwards;`}
  ${props => props.$needsDate && css`
    border-color: #146ff5;
    box-shadow: 0 0 0 2px #146ff538, 0 5px 14px #146ff52b;
    small { color: #0756c9; font-weight: 700; }
    &::before { content: ''; position: absolute; inset: -4px; border: 2px solid #146ff5; border-radius: 12px; pointer-events: none; opacity: .45; }
    @media (prefers-reduced-motion: no-preference) { &::before { animation: ${datePulse} 1.8s cubic-bezier(.4, 0, .2, 1) infinite; } }
  `}
  @media (prefers-reduced-motion: reduce) { animation: none; transition: none; }

  &:focus-visible {
    outline: 2px solid #146ff5;
    outline-offset: 3px;
  }

  b {
    color: #263348;
    font-size: 12px;
    margin-left: auto;
  }

  small {
    color: #7d899b;
    font-size: 10px;
    flex-basis: 100%;
    font-weight: 500;
    line-height: 1.35;
  }
`;

const HoverActions = styled.div`
  position: absolute; left: calc(100% - 1px); top: 50%; padding: 0 6px; transform: translateY(-50%);
  opacity: 0; pointer-events: none;
`;
const Recommendation = styled.span`flex-basis: 100%; color: #087c59; font-size: 9px; line-height: 1.3; font-weight: 600;`;
const SimilarButton = styled.button`display: block; width: 100%; margin-top: 4px; padding: 6px; border: 1px solid #c8defc; border-radius: 7px; color: #0756c9; background: white; font-size: 10px; font-weight: 700; cursor: pointer; &:focus-visible { outline: 2px solid #146ff5; }`;
const EdgeShell = styled.div<{ $exiting?: boolean }>`
  position: absolute; pointer-events: ${props => props.$exiting ? 'none' : 'all'}; opacity: ${props => props.$exiting ? 0 : 1};
  transition: opacity 320ms cubic-bezier(.4, 0, 1, 1);
  @media (prefers-reduced-motion: reduce) { transition: none; }
  &:hover ${HoverActions}, &:focus-within ${HoverActions} { opacity: 1; pointer-events: all; }
  @media (hover: none) { ${HoverActions} { position: static; transform: none; opacity: 1; pointer-events: all; padding-top: 5px; } }
`;
