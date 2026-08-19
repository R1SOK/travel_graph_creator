import '@xyflow/react/dist/style.css';

import {
  applyNodeChanges,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type EdgeMouseHandler,
  type Node,
  type NodeChange,
  type NodeMouseHandler,
  type ReactFlowInstance,
} from '@xyflow/react';
import { Maximize2, Minus, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';

import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { projectBackendGraph } from '@/domain/travel-graph/graphAdapter';
import { mergeGraphNodes } from '@/domain/travel-graph/graphState';
import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

import { TravelLocationNode } from './GraphNodes';
import { TransportEdge } from './TransportEdge';

type TravelGraphCanvasProps = {
  graph?: BackendTravelGraph;
  onNodeSelect: (data: TravelNodeData) => void;
  onEdgeSelect: (data: TransportEdgeData) => void;
};

const nodeTypes = { travel: TravelLocationNode };
const edgeTypes = { transport: TransportEdge };

export function TravelGraphCanvas({ graph, onNodeSelect, onEdgeSelect }: TravelGraphCanvasProps) {
  const projectedGraph = useMemo(
    () => {
      const projected = graph ? projectBackendGraph(graph) : { nodes: [], edges: [] };
      return {
        ...projected,
        edges: projected.edges.map(edge => ({
          ...edge,
          data: edge.data ? { ...edge.data, onSelect: () => onEdgeSelect(edge.data!) } : edge.data,
        })),
      };
    },
    [graph, onEdgeSelect],
  );
  const [nodes, setNodes] = useState<Node<TravelNodeData>[]>([]);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<Node<TravelNodeData>, Edge<TransportEdgeData>>>();
  const graphLayoutKey = graph
    ? `${graph.graphId}:${graph.generatedAt ?? ''}:${projectedGraph.nodes.map(node => node.id).join(',')}`
    : 'empty';

  useEffect(() => {
    setNodes(current => mergeGraphNodes(current, projectedGraph.nodes));
  }, [projectedGraph.nodes]);

  useEffect(() => {
    if (!flowInstance || nodes.length === 0) return;
    const animationFrame = requestAnimationFrame(() => {
      void flowInstance.fitView({ duration: 300, padding: 0.18 });
    });
    return () => cancelAnimationFrame(animationFrame);
  }, [flowInstance, graphLayoutKey, nodes.length]);

  const handleNodeClick: NodeMouseHandler<Node<TravelNodeData>> = (_, node) => onNodeSelect(node.data);
  const handleEdgeClick: EdgeMouseHandler<Edge<TransportEdgeData>> = (_, edge) => {
    if (edge.data) onEdgeSelect(edge.data);
  };
  const handleNodesChange = useCallback((changes: NodeChange<Node<TravelNodeData>>[]) => {
    setNodes(current => applyNodeChanges(changes, current));
  }, []);

  return (
    <Canvas>
      <ReactFlow
        edges={projectedGraph.edges}
        minZoom={0.4}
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
        snapGrid={[8, 8]}
        snapToGrid
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#e5eaf0" gap={24} size={1} />
        <StyledControls showInteractive={false}>
          <Minus />
          <Plus />
          <Maximize2 />
        </StyledControls>
        {nodes.length > 0 && <MiniMap maskColor="rgba(255, 255, 255, .72)" nodeColor="#d6e7ff" pannable zoomable />}
      </ReactFlow>
      {nodes.length === 0 && (
        <EmptyState>
          <Sparkles size={22} />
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
    right: 20px;
    bottom: 20px;
    overflow: hidden;
    border: 1px solid #e3e8ef;
    border-radius: 12px;
    background: #fff;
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
