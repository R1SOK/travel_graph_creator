import '@xyflow/react/dist/style.css';

import { Background, Controls, MiniMap, ReactFlow, type Edge, type Node, type NodeChange, type NodeMouseHandler, type XYPosition } from '@xyflow/react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

import { TravelLocationNode } from './GraphNodes';
import { TransportEdge } from './TransportEdge';

type TravelGraphCanvasProps = {
  onNodeSelect: (data: TravelNodeData) => void;
  selectedRoute: 'bangkok-phuket' | 'phuket-only';
};

const nodeTypes = { travel: TravelLocationNode };
const edgeTypes = { transport: TransportEdge };

export function TravelGraphCanvas({ onNodeSelect, selectedRoute }: TravelGraphCanvasProps) {
  const [nodePositions, setNodePositions] = useState<Record<string, XYPosition>>({});

  const generatedNodes = useMemo<Node<TravelNodeData>[]>(
    () => [
      { id: 'samara', type: 'travel', position: { x: 20, y: 300 }, data: { title: 'Самара', subtitle: 'KUF', detail: 'Начало поездки · 1–7 сентября', kind: 'origin', status: 'candidate', image: 'samara' } },
      { id: 'moscow', type: 'travel', position: { x: 250, y: 145 }, data: { title: 'Через Москву', detail: '1 пересадка', price: 'от 18 200 ₽', duration: '10–12 ч', kind: 'airport', status: 'alternative' } },
      { id: 'direct', type: 'travel', position: { x: 250, y: 350 }, data: { title: 'Прямой из Самары', detail: 'Прямой рейс', price: 'от 46 660 ₽', duration: '8 ч 45 мин', kind: 'airport', status: 'candidate' } },
      { id: 'svo', type: 'travel', position: { x: 455, y: 108 }, data: { title: 'Шереметьево', subtitle: 'SVO', detail: 'Пересадка · 2–4 ч', kind: 'airport', status: 'alternative' } },
      { id: 'vko', type: 'travel', position: { x: 455, y: 245 }, data: { title: 'Внуково', subtitle: 'VKO', detail: 'Пересадка · 2–4 ч', kind: 'airport', status: 'alternative' } },
      { id: 'bangkok', type: 'travel', position: { x: 675, y: 138 }, data: { title: 'Бангкок', subtitle: 'BKK · Таиланд', detail: '1–3 ночи', price: 'от 46 660 ₽', duration: '8 ч 20 мин', kind: 'city', status: selectedRoute === 'bangkok-phuket' ? 'candidate' : 'alternative', image: 'bangkok' } },
      { id: 'phuket', type: 'travel', position: { x: 675, y: 385 }, data: { title: 'Пхукет', subtitle: 'HKT · Таиланд', detail: '5–7 ночей', price: 'от 47 170 ₽', duration: '8 ч 35 мин', kind: 'city', status: selectedRoute === 'phuket-only' ? 'selected' : 'candidate', image: 'phuket' } },
      { id: 'route-bangkok', type: 'travel', position: { x: 940, y: 130 }, data: { title: 'Бангкок → Пхукет', detail: '2–3 ночи в Бангкоке · 5–7 ночей на Пхукете', price: 'от 73 830 ₽', duration: '7–9 дней', kind: 'city', status: selectedRoute === 'bangkok-phuket' ? 'selected' : 'candidate' } },
      { id: 'route-phuket', type: 'travel', position: { x: 940, y: 390 }, data: { title: 'Только Пхукет', detail: 'Больше моря и пляжей', price: 'от 47 170 ₽', duration: '5–7 дней', kind: 'city', status: selectedRoute === 'phuket-only' ? 'selected' : 'candidate' } },
      { id: 'hotel', type: 'travel', position: { x: 1180, y: 340 }, data: { title: 'Отели на Пхукете', detail: '243 варианта', price: 'от 2 800 ₽ / ночь', kind: 'hotel', status: 'candidate', image: 'hotel' } },
      { id: 'activities', type: 'travel', position: { x: 1180, y: 145 }, data: { title: 'Чем заняться', detail: 'Острова · пляжи · дайвинг', price: 'от 0 ₽', kind: 'activity', status: 'alternative' } },
      { id: 'return', type: 'travel', position: { x: 1430, y: 280 }, data: { title: 'Обратно в Самару', detail: '8–9 сентября', price: 'от 46 660 ₽', duration: '8 ч 20 мин', kind: 'return', status: 'candidate' } },
    ],
    [selectedRoute],
  );

  const nodes = useMemo(
    () => generatedNodes.map(node => ({ ...node, position: nodePositions[node.id] ?? node.position })),
    [generatedNodes, nodePositions],
  );

  const edges = useMemo<Edge<TransportEdgeData>[]>(
    () => [
      { id: 'e-samara-moscow', source: 'samara', target: 'moscow', type: 'transport', data: { label: 'через Москву', status: 'alternative', mode: 'transfer' } },
      { id: 'e-samara-direct', source: 'samara', target: 'direct', type: 'transport', data: { label: 'прямой', price: 'от 46 660 ₽', status: 'candidate' } },
      { id: 'e-moscow-svo', source: 'moscow', target: 'svo', type: 'transport', data: { label: 'SVO', status: 'alternative' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-moscow-vko', source: 'moscow', target: 'vko', type: 'transport', data: { label: 'VKO', status: 'alternative' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-svo-bangkok', source: 'svo', target: 'bangkok', type: 'transport', data: { label: 'Аэрофлот', duration: '11 ч 10 мин', status: 'candidate' } },
      { id: 'e-direct-phuket', source: 'direct', target: 'phuket', type: 'transport', data: { label: 'рейс в HKT', duration: '8 ч 45 мин', status: selectedRoute === 'phuket-only' ? 'selected' : 'candidate' } },
      { id: 'e-bangkok-route', source: 'bangkok', target: 'route-bangkok', type: 'transport', data: { label: 'внутренний перелёт', price: 'от 2 850 ₽', status: selectedRoute === 'bangkok-phuket' ? 'selected' : 'candidate' } },
      { id: 'e-phuket-route', source: 'phuket', target: 'route-phuket', type: 'transport', data: { label: 'остаться на Пхукете', status: selectedRoute === 'phuket-only' ? 'selected' : 'candidate', mode: 'transfer' } },
      { id: 'e-bangkok-hotel', source: 'route-bangkok', target: 'hotel', type: 'transport', data: { label: 'отели на Пхукете', status: selectedRoute === 'bangkok-phuket' ? 'selected' : 'candidate', mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-route-hotel', source: 'route-phuket', target: 'hotel', type: 'transport', data: { label: 'проживание', status: 'candidate', mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-route-activities', source: 'route-bangkok', target: 'activities', type: 'transport', data: { label: 'активности', status: 'alternative', mode: 'transfer' }, style: { strokeDasharray: '4 5' } },
      { id: 'e-hotel-return', source: 'hotel', target: 'return', type: 'transport', data: { label: 'обратный рейс', duration: '8 ч 20 мин', status: 'candidate' } },
      { id: 'e-activities-return', source: 'activities', target: 'return', type: 'transport', data: { label: 'обратный рейс', status: 'alternative' }, style: { strokeDasharray: '4 5' } },
    ],
    [selectedRoute],
  );

  const handleNodeClick: NodeMouseHandler<Node<TravelNodeData>> = (_, node) => onNodeSelect(node.data);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    setNodePositions(current => {
      const next = { ...current };
      for (const change of changes) {
        if (change.type === 'position' && change.position) next[change.id] = change.position;
      }
      return next;
    });
  }, []);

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
        <MiniMap maskColor="rgba(255, 255, 255, .72)" nodeColor="#d6e7ff" pannable zoomable />
      </ReactFlow>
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
