import '@xyflow/react/dist/style.css';

import {
  applyNodeChanges,
  Background,
  Controls,
  ControlButton,
  getNodesBounds,
  MiniMap,
  ReactFlow,
  type Edge,
  type EdgeMouseHandler,
  type Node,
  type NodeChange,
  type NodeMouseHandler,
  type ReactFlowInstance,
} from '@xyflow/react';
import { Maximize2, Plane } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';

import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { projectBackendGraph } from '@/domain/travel-graph/graphAdapter';
import { mergeGraphNodes } from '@/domain/travel-graph/graphState';
import type { TransportChoice, TransportDecision } from '@/domain/travel-graph/transportDecisions';
import type { HotelChoice } from '@/domain/travel-graph/hotelDecisions';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

import { TravelLocationNode } from './GraphNodes';
import { TransportEdge } from './TransportEdge';
import { centeredLabelOffsets, layoutLabelLanes, DEFAULT_LABEL_HEIGHT } from './labelLayout';
import { introSchedule } from './introSchedule';
import { findFreePosition, overlaps, placeLabels, type LabelRect, type Rect } from './collisionLayout';

type TravelGraphCanvasProps = {
  graph?: BackendTravelGraph;
  animateInitial?: boolean;
  exitingStageId?: string;
  onNodeSelect: (data: TravelNodeData) => void;
  onEdgeSelect: (data: TransportEdgeData) => void;
  onDecision?: (choice: TransportChoice, decision: TransportDecision) => void;
  onHotelDecision?: (choice: HotelChoice, selected: boolean) => void;
  onHotelSearch?: (cityId: string) => void;
  hotelDecisionDisabled?: boolean;
};

const nodeTypes = { travel: TravelLocationNode };
const edgeTypes = { transport: TransportEdge };

export function TravelGraphCanvas({ graph, animateInitial = true, exitingStageId, onNodeSelect, onEdgeSelect, onDecision, onHotelDecision, onHotelSearch, hotelDecisionDisabled }: TravelGraphCanvasProps) {
  const canvasRef = useRef<HTMLElement>(null);
  const pinnedIds = useRef(new Set<string>());
  const intro = useRef<{ graphId?: string; nodes: Map<string, { delay: number; until: number }>; edges: Map<string, { delay: number; until: number }> }>({ nodes: new Map(), edges: new Map() });
  const [labelHeights, setLabelHeights] = useState<Record<string, number>>({});
  const [labelRects, setLabelRects] = useState<Record<string, LabelRect>>({});
  const reportGeometry = useCallback((id: string, rect: Omit<LabelRect, 'id'> | undefined) => {
    setLabelRects(current => {
      const previous = current[id];
      if (!rect) { if (!previous) return current; const next = { ...current }; delete next[id]; return next; }
      const rounded = { id, ...rect, x: Math.round(rect.x * 10) / 10, y: Math.round(rect.y * 10) / 10 };
      if (previous && previous.x === rounded.x && previous.y === rounded.y && previous.width === rounded.width && previous.height === rounded.height && previous.dragging === rounded.dragging) return current;
      return { ...current, [id]: rounded };
    });
  }, []);
  const measureLabel = useCallback((id: string, height: number) => {
    setLabelHeights(current => current[id] === height ? current : { ...current, [id]: height });
  }, []);
  const projectedGraph = useMemo(
    () => {
      const projected = graph ? projectBackendGraph(graph, exitingStageId) : { nodes: [], edges: [] };
      const firstGraph = intro.current.graphId !== graph?.graphId;
      if (firstGraph) intro.current = { graphId: graph?.graphId, nodes: new Map(), edges: new Map() };
      const newEdges = projected.edges.filter(edge => !intro.current.edges.has(edge.id));
      const schedule = introSchedule(projected.nodes, newEdges);
      const now = Date.now();
      const makeIntro = (delay: number, selected: boolean) => ({ delay, until: selected || (firstGraph && !animateInitial) ? 0 : now + delay + 900 });
      for (const node of projected.nodes) {
        if (!intro.current.nodes.has(node.id)) intro.current.nodes.set(node.id, makeIntro(schedule.nodeDelays.get(node.id) ?? 0, node.data.status === 'selected'));
        if (node.data.status === 'selected') intro.current.nodes.get(node.id)!.until = 0;
      }
      for (const edge of newEdges) intro.current.edges.set(edge.id, makeIntro(schedule.edgeDelays.get(edge.id) ?? 0, edge.data?.status === 'selected'));
      for (const edge of projected.edges) if (edge.data?.status === 'selected') intro.current.edges.get(edge.id)!.until = 0;
      const delayFor = (entry?: { delay: number; until: number }) => entry && entry.until > now ? entry.delay : undefined;
      return {
        ...projected,
        nodes: projected.nodes.map(node => ({ ...node, data: { ...node.data, introDelayMs: delayFor(intro.current.nodes.get(node.id)), onHotelDecision, onHotelSearch, hotelDecisionDisabled } })),
        edges: projected.edges.map(edge => ({
          ...edge,
          data: edge.data ? { ...edge.data, introDelayMs: delayFor(intro.current.edges.get(edge.id)), onDecision, onSelect: () => onEdgeSelect(edge.data!) } : edge.data,
        })),
      };
    },
    [graph, animateInitial, exitingStageId, onEdgeSelect, onDecision, onHotelDecision, onHotelSearch, hotelDecisionDisabled],
  );
  const [nodes, setNodes] = useState<Node<TravelNodeData>[]>([]);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<Node<TravelNodeData>, Edge<TransportEdgeData>>>();
  const measuredLayoutKey = nodes.map(node => `${node.id}:${node.measured?.width ?? 0}:${node.measured?.height ?? 0}`).join(',');
  const graphLayoutKey = graph
    ? `${graph.graphId}:${graph.generatedAt ?? ''}:${projectedGraph.nodes.map(node => node.id).join(',')}`
    : 'empty';

  useEffect(() => {
    setNodes(current => mergeGraphNodes(current, projectedGraph.nodes, pinnedIds.current));
  }, [projectedGraph.nodes]);

  useEffect(() => {
    setNodes(current => {
      const occupied: Rect[] = [];
      const positions = new Map<string, { x: number; y: number }>();
      const ordered = [...current].sort((a, b) => Number(pinnedIds.current.has(b.id)) - Number(pinnedIds.current.has(a.id)));
      for (const node of ordered) {
        const rect = { ...node.position, width: node.measured?.width ?? (node.data.imageUrl ? 180 : 158), height: node.measured?.height ?? 112 };
        const placed = pinnedIds.current.has(node.id) ? rect : findFreePosition(rect, occupied);
        positions.set(node.id, { x: placed.x, y: placed.y });
        occupied.push(placed);
      }
      if (current.every(node => positions.get(node.id)?.y === node.position.y)) return current;
      return current.map(node => ({ ...node, position: positions.get(node.id) ?? node.position }));
    });
  }, [measuredLayoutKey, graphLayoutKey]);

  const labelLayout = useMemo(() => layoutLabelLanes(projectedGraph.edges, labelHeights), [projectedGraph.edges, labelHeights]);
  const centeredOffsets = useMemo(() => centeredLabelOffsets(projectedGraph.edges, labelHeights), [projectedGraph.edges, labelHeights]);
  const collisionPositions = useMemo(() => {
    const active = new Set(projectedGraph.edges.map(edge => edge.id));
    const obstacles = nodes.map(node => ({ ...node.position, width: node.measured?.width ?? (node.data.imageUrl ? 180 : 158), height: node.measured?.height ?? 112 }));
    return placeLabels(Object.values(labelRects).filter(rect => active.has(rect.id)), obstacles);
  }, [nodes, labelRects, projectedGraph.edges]);
  const edges = useMemo(() => projectedGraph.edges.map(edge => ({
    ...edge,
    data: edge.data ? {
      ...edge.data,
      labelOffset: centeredOffsets[edge.id] ?? edge.data.labelOffset,
      outerDistance: labelLayout.distances[edge.id],
      labelHeight: labelHeights[edge.id] ?? DEFAULT_LABEL_HEIGHT,
      onLabelMeasure: measureLabel,
      collisionPosition: collisionPositions[edge.id],
      onLabelGeometry: reportGeometry,
    } : undefined,
  })), [projectedGraph.edges, labelLayout, centeredOffsets, labelHeights, measureLabel, collisionPositions, reportGeometry]);
  const topMargin = labelLayout.margins.top;
  const bottomMargin = labelLayout.margins.bottom;
  const fitRoute = useCallback(() => {
    if (!flowInstance || flowInstance.getNodes().length === 0) return;
    const bounds = getNodesBounds(flowInstance.getNodes().map(node => ({
      ...node,
      width: node.measured?.width ?? 158,
      height: node.measured?.height ?? 112,
    })));
    let left = bounds.x;
    let right = bounds.x + bounds.width;
    let top = bounds.y - topMargin;
    let bottom = bounds.y + bounds.height + bottomMargin;
    // Manually moved flight labels also belong to the visible route bounds.
    canvasRef.current?.querySelectorAll<HTMLElement>('[data-transport-label]').forEach(label => {
      const rect = label.getBoundingClientRect();
      const start = flowInstance.screenToFlowPosition({ x: rect.left, y: rect.top });
      const end = flowInstance.screenToFlowPosition({ x: rect.right, y: rect.bottom });
      left = Math.min(left, start.x);
      right = Math.max(right, end.x);
      top = Math.min(top, start.y);
      bottom = Math.max(bottom, end.y);
    });
    void flowInstance.fitBounds({
      x: left, y: top, width: right - left, height: bottom - top,
    }, { duration: 300, padding: 0.18 });
  }, [flowInstance, topMargin, bottomMargin]);

  useEffect(() => {
    if (!flowInstance || nodes.length === 0) return;
    const animationFrame = requestAnimationFrame(fitRoute);
    return () => cancelAnimationFrame(animationFrame);
  }, [fitRoute, flowInstance, graphLayoutKey, measuredLayoutKey, nodes.length]);

  const handleNodeClick: NodeMouseHandler<Node<TravelNodeData>> = (_, node) => onNodeSelect(node.data);
  const handleEdgeClick: EdgeMouseHandler<Edge<TransportEdgeData>> = (_, edge) => {
    if (edge.data) onEdgeSelect(edge.data);
  };
  const handleNodesChange = useCallback((changes: NodeChange<Node<TravelNodeData>>[]) => {
    setNodes(current => {
      let updated = current;
      for (const change of changes) {
        if (change.type === 'position' && change.position) {
          const node = updated.find(item => item.id === change.id);
          if (node) {
            const rect = { ...change.position, width: node.measured?.width ?? 158, height: node.measured?.height ?? 112 };
            const blocked = updated.some(other => other.id !== node.id && overlaps(rect, { ...other.position, width: other.measured?.width ?? 158, height: other.measured?.height ?? 112 }));
            if (blocked) continue;
            if (change.dragging) pinnedIds.current.add(change.id);
          }
        }
        updated = applyNodeChanges([change], updated);
      }
      return updated;
    });
  }, []);

  return (
    <Canvas ref={canvasRef}>
      <ReactFlow
        edges={edges}
        minZoom={0.15}
        nodes={nodes}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={setFlowInstance}
        onEdgeClick={handleEdgeClick}
        onNodeClick={handleNodeClick}
        onNodesChange={handleNodesChange}
        nodesDraggable
        nodesConnectable={false}
        panOnDrag={[1]}
        panOnScroll
        zoomOnScroll={false}
        zoomOnPinch
        snapGrid={[8, 8]}
        snapToGrid
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#e5eaf0" gap={24} size={1} />
        <StyledControls showInteractive={false} showFitView={false}>
          <ControlButton onClick={fitRoute} title="Вписать маршрут" aria-label="Вписать маршрут">
            <Maximize2 />
          </ControlButton>
        </StyledControls>
        {nodes.length > 0 && <MiniMap position="top-right" maskColor="rgba(255, 255, 255, .72)" nodeColor="#d6e7ff" pannable zoomable />}
      </ReactFlow>
      {nodes.length === 0 && (
        <EmptyState>
          <Plane size={22} aria-hidden="true" />
          <strong>Маршрут пока не построен</strong>
          <span>Опишите поездку в чате слева — граф появится здесь.</span>
        </EmptyState>
      )}
    </Canvas>
  );
}

const Canvas = styled.section`
  position: relative;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  background: linear-gradient(180deg, #fbfcfe 0%, #f6f8fb 100%);

  .react-flow__minimap {
    right: 8px;
    top: 8px;
    bottom: auto;
    margin: 0;
    overflow: hidden;
    border: 1px solid #e3e8ef;
    border-radius: 12px;
    background: #fff;
    transform: scale(.7);
    transform-origin: top right;
    transition: transform 220ms cubic-bezier(.2, .8, .2, 1);
    &:hover, &:focus-within { transform: scale(2); }
    @media (prefers-reduced-motion: reduce) { transition: none; }
  }
`;

const EmptyState = styled.div`
  position: absolute;
  top: 50%;
  left: 50%;
  display: grid;
  max-width: 320px;
  gap: 7px;
  justify-items: center;
  color: #8a96a8;
  text-align: center;
  pointer-events: none;
  transform: translate(-50%, -50%);

  svg { color: #ff7a32; }
  strong { color: #526076; font-size: 14px; }
  span { font-size: 11px; line-height: 1.5; }
`;

const StyledControls = styled(Controls)`
  bottom: 22px;
  left: 20px;
  box-shadow: 0 5px 20px rgba(38, 53, 77, 0.1);

  button {
    width: 32px;
    height: 32px;
    border-color: #e2e7ee;
    color: #536175;
    background: #fff;
  }

  svg {
    width: 14px;
    height: 14px;
  }
`;
