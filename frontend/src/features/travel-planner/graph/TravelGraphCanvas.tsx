import '@xyflow/react/dist/style.css';

import {
  applyNodeChanges,
  Background,
  Controls,
  ControlButton,
  ConnectionMode,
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
import { CircleHelp, Maximize2, Plane } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';

import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { tripProgress } from '@/domain/travel-graph/tripProgress';
import { projectBackendGraph, projectGraphWithOfferPreview } from '@/domain/travel-graph/graphAdapter';
import { mergeGraphNodes } from '@/domain/travel-graph/graphState';
import { sameTransportChoice, type TransportChoice, type TransportDecision } from '@/domain/travel-graph/transportDecisions';
import type { HotelChoice } from '@/domain/travel-graph/hotelDecisions';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

import { TravelLocationNode } from './GraphNodes';
import { TransportEdge } from './TransportEdge';
import { centeredLabelOffsets, layoutLabelLanes, DEFAULT_LABEL_HEIGHT } from './labelLayout';
import { introSchedule } from './introSchedule';
import { findFreePosition, overlaps, placeLabels, type LabelRect, type Rect } from './collisionLayout';

type TravelGraphCanvasProps = {
  graph?: BackendTravelGraph;
  planning?: boolean;
  animateInitial?: boolean;
  exitingStageId?: string;
  highlightedChoice?: TransportChoice;
  inspectorWidth?: number;
  fitHighlightedChoice?: boolean;
  onNodeSelect: (data: TravelNodeData) => void;
  onEdgeSelect: (data: TransportEdgeData) => void;
  onDecision?: (choice: TransportChoice, decision: TransportDecision) => void;
  onFindSimilar?: (choice: TransportChoice) => void;
  onHotelDecision?: (choice: HotelChoice, selected: boolean) => void;
  onHotelSearch?: (cityId: string) => void;
  hotelDecisionDisabled?: boolean;
  onCityRemove?: (cityId: string) => void;
  onCityConfirm?: (cityId: string, confirmed: boolean) => void;
  onCityHandleClick?: (cityId: string, anchor: DOMRect) => void;
  onConnectCities?: (fromId: string, toId: string) => void;
};

const nodeTypes = { travel: TravelLocationNode };
const edgeTypes = { transport: TransportEdge };

export function TravelGraphCanvas({ graph, planning = false, animateInitial = true, exitingStageId, highlightedChoice, inspectorWidth = 0, fitHighlightedChoice = false, onNodeSelect, onEdgeSelect, onDecision, onFindSimilar, onHotelDecision, onHotelSearch, hotelDecisionDisabled, onCityRemove, onCityConfirm, onCityHandleClick, onConnectCities }: TravelGraphCanvasProps) {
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
  const baselineGraph = useMemo(() => graph ? projectBackendGraph(graph, exitingStageId) : { nodes: [], edges: [] }, [graph, exitingStageId]);
  const projectedGraph = useMemo(
    () => {
      const needsPreview = graph && highlightedChoice && !baselineGraph.edges.some(edge => sameTransportChoice(edge.data?.choice, highlightedChoice));
      const projected = needsPreview ? projectGraphWithOfferPreview(graph, highlightedChoice, exitingStageId) : baselineGraph;
      const progress = graph ? tripProgress(graph) : undefined;
      const nextStage = progress?.stages[progress.nextIndex];
      const highlightedNodeIds = new Set(projected.edges.filter(edge => sameTransportChoice(edge.data?.choice, highlightedChoice)).flatMap(edge => [edge.source, edge.target]));
      const firstGraph = intro.current.graphId !== graph?.graphId;
      if (firstGraph) intro.current = { graphId: graph?.graphId, nodes: new Map(), edges: new Map() };
      const newEdges = projected.edges.filter(edge => !intro.current.edges.has(edge.id));
      const schedule = introSchedule(projected.nodes, newEdges);
      const now = Date.now();
      const makeIntro = (delay: number, selected: boolean) => ({ delay, until: selected || (firstGraph && !animateInitial) ? 0 : now + delay + 900 });
      for (const node of projected.nodes) {
        if (!intro.current.nodes.has(node.id)) intro.current.nodes.set(node.id, makeIntro(schedule.nodeDelays.get(node.id) ?? 0, node.data.status === 'selected' || Boolean(node.data.isPreview)));
        if (node.data.status === 'selected') intro.current.nodes.get(node.id)!.until = 0;
      }
      for (const edge of newEdges) intro.current.edges.set(edge.id, makeIntro(schedule.edgeDelays.get(edge.id) ?? 0, edge.data?.status === 'selected' || Boolean(edge.data?.isPreview)));
      for (const edge of projected.edges) if (edge.data?.status === 'selected') intro.current.edges.get(edge.id)!.until = 0;
      const delayFor = (entry?: { delay: number; until: number }) => entry && entry.until > now ? entry.delay : undefined;
      return {
        ...projected,
        nodes: projected.nodes.map(node => ({ ...node, data: { ...node.data, highlighted: highlightedNodeIds.has(node.id), introDelayMs: delayFor(intro.current.nodes.get(node.id)), onHotelDecision, onHotelSearch, hotelDecisionDisabled, onCityRemove, onCityConfirm, onCityHandleClick } })),
        edges: projected.edges.map(edge => ({
          ...edge,
          zIndex: sameTransportChoice(edge.data?.choice, highlightedChoice) ? 2 : undefined,
          data: edge.data ? { ...edge.data, needsDate: Boolean(!planning && nextStage && !nextStage.departureDate && edge.data.stageId === nextStage.id && !edge.data.isHotel), highlighted: sameTransportChoice(edge.data.choice, highlightedChoice), introDelayMs: delayFor(intro.current.edges.get(edge.id)), onDecision, onFindSimilar, onSelect: () => onEdgeSelect(edge.data!) } : edge.data,
        })),
      };
    },
    [graph, baselineGraph, highlightedChoice, animateInitial, planning, exitingStageId, onEdgeSelect, onDecision, onFindSimilar, onHotelDecision, onHotelSearch, hotelDecisionDisabled, onCityRemove, onCityConfirm, onCityHandleClick],
  );
  const [nodes, setNodes] = useState<Node<TravelNodeData>[]>([]);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<Node<TravelNodeData>, Edge<TransportEdgeData>>>();
  const measuredLayoutKey = nodes.map(node => `${node.id}:${node.measured?.width ?? 0}:${node.measured?.height ?? 0}`).join(',');
  const baselineMeasuredLayoutKey = nodes.filter(node => !node.data.isPreview).map(node => `${node.id}:${node.measured?.width ?? 0}:${node.measured?.height ?? 0}`).join(',');
  const baselineNodeCount = nodes.filter(node => !node.data.isPreview).length;
  const graphLayoutKey = graph
    ? `${graph.graphId}:${graph.generatedAt ?? ''}:${baselineGraph.nodes.map(node => node.id).join(',')}`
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
  const fitLabelLayout = useMemo(() => layoutLabelLanes(projectedGraph.edges.filter(edge => !edge.data?.isPreview), labelHeights), [projectedGraph.edges, labelHeights]);
  const topMargin = fitLabelLayout.margins.top;
  const bottomMargin = fitLabelLayout.margins.bottom;
  const allMarginsRef = useRef(labelLayout.margins);
  allMarginsRef.current = labelLayout.margins;
  const latestGraph = useRef(graph);
  latestGraph.current = graph;
  const fitRoute = useCallback((includePreview = false, focusFirstStage = false) => {
    if (!flowInstance) return;
    const currentGraph = latestGraph.current;
    const stableNodes = flowInstance.getNodes().filter(node => includePreview || !node.data.isPreview);
    if (stableNodes.length === 0) return;
    // On a narrow screen, fitting a multi-city sample makes all text unreadable.
    // Start at the first leg; the existing fit control still shows the whole route.
    if (focusFirstStage && currentGraph?.graphId.startsWith('example_') && !currentGraph.edges.length && (canvasRef.current?.clientWidth ?? 0) < 600) {
      const firstStage = currentGraph.stages[0];
      const firstLeg = stableNodes.filter(node => node.id === firstStage?.fromCityNodeId || node.id === firstStage?.toCityNodeId);
      if (firstLeg.length === 2) {
        const firstBounds = getNodesBounds(firstLeg.map(node => ({ ...node, width: node.measured?.width ?? 158, height: node.measured?.height ?? 112 })));
        void flowInstance.setCenter(firstBounds.x + firstBounds.width / 2, firstBounds.y + firstBounds.height / 2, {
          zoom: 0.58, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300,
        });
        return;
      }
    }
    const bounds = getNodesBounds(stableNodes.map(node => ({
      ...node,
      width: node.measured?.width ?? 158,
      height: node.measured?.height ?? 112,
    })));
    let left = bounds.x;
    let right = bounds.x + bounds.width;
    let top = bounds.y - (includePreview ? allMarginsRef.current.top : topMargin);
    let bottom = bounds.y + bounds.height + (includePreview ? allMarginsRef.current.bottom : bottomMargin);
    // Manually moved flight labels also belong to the visible route bounds.
    canvasRef.current?.querySelectorAll<HTMLElement>('[data-transport-label]').forEach(label => {
      if (!includePreview && label.dataset.preview === 'true') return;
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
    }, { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300, padding: 0.18 });
  }, [flowInstance, topMargin, bottomMargin]);

  useEffect(() => {
    if (!flowInstance || baselineNodeCount === 0) return;
    const animationFrame = requestAnimationFrame(() => fitRoute(false, true));
    return () => cancelAnimationFrame(animationFrame);
  }, [fitRoute, flowInstance, graphLayoutKey, baselineMeasuredLayoutKey, baselineNodeCount]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !flowInstance) return;
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      if (canvas.clientWidth === width && canvas.clientHeight === height) return;
      width = canvas.clientWidth; height = canvas.clientHeight;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fitRoute(false, true), 180);
    });
    observer.observe(canvas);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [fitRoute, flowInstance]);

  useEffect(() => {
    if (!fitHighlightedChoice || !highlightedChoice) return;
    const timer = window.setTimeout(() => fitRoute(true), 240);
    return () => window.clearTimeout(timer);
  }, [fitHighlightedChoice, highlightedChoice, fitRoute]);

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
    <Canvas ref={canvasRef} $inspectorWidth={inspectorWidth} $previewPinned={fitHighlightedChoice}>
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
        nodesConnectable
        connectionMode={ConnectionMode.Loose}
        connectionLineStyle={{ stroke: '#146ff5', strokeWidth: 2 }}
        isValidConnection={connection => Boolean(connection.source && connection.target && connection.source !== connection.target && graph?.nodes.some(node => node.type === 'city' && node.id === connection.source) && graph?.nodes.some(node => node.type === 'city' && node.id === connection.target))}
        onConnect={connection => { if (connection.source && connection.target) onConnectCities?.(connection.source, connection.target); }}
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
          <ControlButton onClick={() => fitRoute()} title="Вписать маршрут" aria-label="Вписать маршрут">
            <Maximize2 />
          </ControlButton>
          {graph && <Popover.Root>
            <Popover.Trigger asChild><button type="button" className="react-flow__controls-button graph-legend-trigger" title="Обозначения на схеме" aria-label="Обозначения на схеме"><CircleHelp /></button></Popover.Trigger>
            <Popover.Portal><LegendContent side="right" align="start" sideOffset={10} aria-label="Обозначения на схеме">
              <strong>Обозначения на схеме</strong>
              <LegendItem><i className="selected" /> Выбран</LegendItem>
              <LegendItem><i className="candidate" /> Кандидат</LegendItem>
              <LegendItem><i className="alternative" /> Альтернатива</LegendItem>
              <LegendItem><i className="rejected">×</i> Отклонён</LegendItem>
              <LegendItem><i className="dashed" /> Пунктир — необязательный или отклонённый</LegendItem>
            </LegendContent></Popover.Portal>
          </Popover.Root>}
        </StyledControls>
        {nodes.length > 0 && <MiniMap position="top-right" maskColor="rgba(255, 255, 255, .72)" nodeColor="#d6e7ff" pannable zoomable />}
      </ReactFlow>
      {nodes.length === 0 && !planning && (
        <EmptyState>
          <Plane size={22} aria-hidden="true" />
          <strong>Маршрут пока не построен</strong>
          <span>После описания поездки здесь появятся города и варианты дороги.</span>
        </EmptyState>
      )}
    </Canvas>
  );
}

const Canvas = styled.section<{ $inspectorWidth: number; $previewPinned: boolean }>`
  position: relative;
  min-width: 0;
  height: 100%;
  margin-right: ${props => props.$inspectorWidth ? props.$inspectorWidth + 24 : 0}px;
  overflow: hidden;
  background: var(--theme-background, linear-gradient(180deg, #fbfcfe 0%, #f6f8fb 100%));
  @media (max-width: 760px) { margin-right: 0; .react-flow__controls { top: ${props => props.$previewPinned ? '76px' : '16px'}; } }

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
  top: 16px;
  bottom: auto;
  left: 20px;
  height: max-content;
  align-self: flex-start;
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
  .graph-legend-trigger svg { fill: none; stroke: currentColor; }
`;

const LegendContent = styled(Popover.Content)`
  z-index: 80; display: grid; gap: 11px; width: min(270px, calc(100vw - 56px)); padding: 16px; border: 1px solid #dfe8f3; border-radius: 14px; color: #53677f; background: #fff; box-shadow: 0 12px 35px #203b6229; font-size: 12px; line-height: 1.4;
  > strong { color: #243650; font-size: 13px; }
  &:focus { outline: none; }
`;
const LegendItem = styled.div`
  display: flex; align-items: center; gap: 9px;
  i { display: grid; place-items: center; flex: 0 0 12px; width: 12px; height: 12px; border-radius: 50%; background: #b7c1ce; }
  .selected { background: #0eaf74; } .candidate { background: #146ff5; }
  .rejected { color: #9f4c4c; background: #f9e3e3; font-style: normal; font-size: 13px; font-weight: 700; }
  .dashed { flex-basis: 18px; width: 18px; height: 0; border-top: 2px dashed #9aa8b9; border-radius: 0; background: transparent; }
`;
