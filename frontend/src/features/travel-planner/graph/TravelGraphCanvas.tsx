import '@xyflow/react/dist/style.css';

import { Background, Controls, MiniMap, ReactFlow, type Edge, type Node, type NodeChange, type NodeMouseHandler, type XYPosition } from '@xyflow/react';
import { Hand, Maximize2, Minus, Plus } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import styled from 'styled-components';

import type { GraphStatus, TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

import { TravelLocationNode } from './GraphNodes';
import { TransportEdge } from './TransportEdge';

type TravelGraphCanvasProps = {
  nodePositions: Record<string, XYPosition>;
  onNodePositionChange: (nodeId: string, position: XYPosition) => void;
  onNodeSelect: (nodeId: string, data: TravelNodeData) => void;
  selectedHotelName?: string;
  selectedRoute?: 'bangkok-phuket' | 'phuket-only';
  selectedTransportDestination?: 'bangkok' | 'phuket';
  transportSelected: boolean;
};

const nodeTypes = { travel: TravelLocationNode };
const edgeTypes = { transport: TransportEdge };

export function TravelGraphCanvas({ nodePositions, onNodePositionChange, onNodeSelect, selectedHotelName, selectedRoute, selectedTransportDestination, transportSelected }: TravelGraphCanvasProps) {
  const selectedPath = useMemo(() => {
    if (!selectedRoute) {
      if (selectedTransportDestination === 'bangkok') {
        return {
          edgeIds: new Set(['e-samara-moscow', 'e-moscow-svo', 'e-svo-bangkok']),
          nodeIds: new Set(['samara', 'moscow', 'svo', 'bangkok']),
        };
      }

      if (selectedTransportDestination === 'phuket') {
        return {
          edgeIds: new Set(['e-samara-moscow', 'e-moscow-svo', 'e-svo-phuket']),
          nodeIds: new Set(['samara', 'moscow', 'svo', 'phuket']),
        };
      }

      return { edgeIds: new Set<string>(), nodeIds: new Set<string>() };
    }

    if (selectedRoute === 'bangkok-phuket') {
      return {
        edgeIds: new Set([
          'e-samara-moscow',
          'e-moscow-svo',
          'e-svo-bangkok',
          'e-bangkok-route',
          'e-bangkok-hotel',
          'e-hotel-return',
        ]),
        nodeIds: new Set(['samara', 'moscow', 'svo', 'bangkok', 'route-bangkok', 'hotel', 'return']),
      };
    }

    return {
      edgeIds: new Set(['e-samara-moscow', 'e-moscow-svo', 'e-svo-phuket', 'e-phuket-route', 'e-route-hotel', 'e-hotel-return']),
      nodeIds: new Set(['samara', 'moscow', 'svo', 'phuket', 'route-phuket', 'hotel', 'return']),
    };
  }, [selectedRoute, selectedTransportDestination]);

  const statusForNode = useCallback(
    (nodeId: string, fallback: GraphStatus = 'candidate') => (selectedPath.nodeIds.has(nodeId) ? 'selected' : fallback),
    [selectedPath],
  );
  const statusForEdge = useCallback(
    (edgeId: string, fallback: GraphStatus = 'candidate') => (selectedPath.edgeIds.has(edgeId) ? 'selected' : fallback),
    [selectedPath],
  );

  const generatedNodes = useMemo<Node<TravelNodeData>[]>(
    () => [
      { id: 'samara', type: 'travel', position: { x: 20, y: 300 }, data: { title: 'Самара', subtitle: 'KUF', detail: 'Начало поездки · 1–7 сентября', kind: 'origin', status: statusForNode('samara'), image: 'samara' } },
      { id: 'moscow', type: 'travel', position: { x: 250, y: 145 }, data: { title: 'Через Москву', detail: '1 пересадка', price: 'от 18 200 ₽', duration: '10–12 ч', kind: 'airport', status: statusForNode('moscow', 'alternative') } },
      { id: 'svo', type: 'travel', position: { x: 455, y: 108 }, data: { title: 'Шереметьево', subtitle: 'SVO', detail: 'Пересадка · 2–4 ч', kind: 'airport', status: statusForNode('svo', 'alternative') } },
      { id: 'bangkok', type: 'travel', position: { x: 675, y: 138 }, data: { title: 'Бангкок', subtitle: 'BKK · Таиланд', detail: '1–3 ночи', price: 'от 46 660 ₽', duration: '8 ч 20 мин', kind: 'city', status: statusForNode('bangkok', 'alternative'), image: 'bangkok' } },
      { id: 'phuket', type: 'travel', position: { x: 675, y: 385 }, data: { title: 'Пхукет', subtitle: 'HKT · Таиланд', detail: '5–7 ночей', price: 'от 47 170 ₽', duration: '8 ч 35 мин', kind: 'city', status: statusForNode('phuket'), image: 'phuket' } },
      { id: 'route-bangkok', type: 'travel', position: { x: 940, y: 130 }, data: { title: 'Бангкок → Пхукет', detail: '2–3 ночи в Бангкоке · 5–7 ночей на Пхукете', price: 'от 73 830 ₽', duration: '7–9 дней', kind: 'city', status: statusForNode('route-bangkok') } },
      { id: 'route-phuket', type: 'travel', position: { x: 940, y: 390 }, data: { title: 'Только Пхукет', detail: 'Больше моря и пляжей', price: 'от 47 170 ₽', duration: '5–7 дней', kind: 'city', status: statusForNode('route-phuket') } },
      { id: 'hotel', type: 'travel', position: { x: 1180, y: 340 }, data: { title: selectedHotelName ?? 'Отели на Пхукете', detail: selectedHotelName ? 'Отель выбран · посмотреть номер' : '243 варианта', price: selectedHotelName ? 'Выбрано ✓' : 'от 2 800 ₽ / ночь', kind: 'hotel', status: statusForNode('hotel'), image: 'hotel' } },
      { id: 'activities', type: 'travel', position: { x: 1180, y: 145 }, data: { title: 'Чем заняться', detail: 'Острова · пляжи · дайвинг', price: 'от 0 ₽', kind: 'activity', status: 'alternative' } },
      { id: 'return', type: 'travel', position: { x: 1430, y: 280 }, data: { title: 'Обратно в Самару', detail: '8–9 сентября', price: 'от 46 660 ₽', duration: '8 ч 20 мин', kind: 'return', status: statusForNode('return') } },
    ],
    [selectedHotelName, statusForNode],
  );

  const nodes = useMemo(
    () => generatedNodes.map(node => ({ ...node, position: nodePositions[node.id] ?? node.position })),
    [generatedNodes, nodePositions],
  );

  const edges = useMemo<Edge<TransportEdgeData>[]>(
    () => [
      { id: 'e-samara-moscow', source: 'samara', target: 'moscow', type: 'transport', data: { label: 'через Москву', status: statusForEdge('e-samara-moscow', 'alternative'), mode: 'transfer' } },
      { id: 'e-moscow-svo', source: 'moscow', target: 'svo', type: 'transport', data: { label: 'SVO', status: statusForEdge('e-moscow-svo', 'alternative') }, style: { strokeDasharray: '4 5' } },
      { id: 'e-svo-bangkok', source: 'svo', target: 'bangkok', type: 'transport', data: { label: transportSelected && selectedRoute === 'bangkok-phuket' ? 'Рейс выбран' : 'Аэрофлот', duration: '11 ч 10 мин', status: statusForEdge('e-svo-bangkok') } },
      { id: 'e-svo-phuket', source: 'svo', target: 'phuket', type: 'transport', data: { label: transportSelected && selectedRoute === 'phuket-only' ? 'Рейс выбран' : 'Аэрофлот', duration: '11 ч 35 мин', status: statusForEdge('e-svo-phuket') } },
      { id: 'e-bangkok-route', source: 'bangkok', target: 'route-bangkok', type: 'transport', data: { label: 'внутренний перелёт', price: 'от 2 850 ₽', status: statusForEdge('e-bangkok-route') } },
      { id: 'e-phuket-route', source: 'phuket', target: 'route-phuket', type: 'transport', data: { label: 'остаться на Пхукете', status: statusForEdge('e-phuket-route'), mode: 'transfer' } },
      { id: 'e-bangkok-hotel', source: 'route-bangkok', target: 'hotel', type: 'transport', data: { label: 'отели на Пхукете', status: statusForEdge('e-bangkok-hotel'), mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-route-hotel', source: 'route-phuket', target: 'hotel', type: 'transport', data: { label: 'проживание', status: statusForEdge('e-route-hotel'), mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-route-activities', source: 'route-bangkok', target: 'activities', type: 'transport', data: { label: 'активности', status: 'alternative', mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-hotel-return', source: 'hotel', target: 'return', type: 'transport', data: { label: 'обратный рейс', duration: '8 ч 20 мин', status: statusForEdge('e-hotel-return') } },
      { id: 'e-activities-return', source: 'activities', target: 'return', type: 'transport', data: { label: 'обратный рейс', status: 'alternative' }, style: { strokeDasharray: '4 5' } },
    ],
    [selectedRoute, statusForEdge, transportSelected],
  );

  const handleNodeClick: NodeMouseHandler<Node<TravelNodeData>> = (_, node) => onNodeSelect(node.id, node.data);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    for (const change of changes) {
      if (change.type === 'position' && change.position) onNodePositionChange(change.id, change.position);
    }
  }, [onNodePositionChange]);

  return (
    <Canvas>
      <ReactFlow
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.4}
        nodes={nodes}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeClick={handleNodeClick}
        onNodesChange={handleNodesChange}
        nodesDraggable
        nodesConnectable={false}
        panActivationKeyCode="Space"
        panOnDrag={false}
        panOnScroll
        zoomOnPinch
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
        <MiniMap maskColor="rgba(255, 255, 255, .72)" nodeColor="#d6e7ff" pannable zoomable />
      </ReactFlow>
      <CanvasHint><Hand size={13} /> Space + drag — переместить поле</CanvasHint>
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

const CanvasHint = styled.div`
  position: absolute;
  z-index: 4;
  right: 194px;
  bottom: 25px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border: 1px solid #e1e7ef;
  border-radius: 9px;
  color: #718096;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 5px 16px rgba(38, 53, 77, 0.07);
  font-size: 10px;
  font-weight: 600;
  pointer-events: none;
`;
