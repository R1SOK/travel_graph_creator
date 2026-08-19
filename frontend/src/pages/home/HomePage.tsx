import { Filter, MoreHorizontal, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';

import type { TravelNodeData } from '@/domain/travel-graph/types';
import { ChatPanel } from '@/features/travel-planner/chat/ChatPanel';
import { TravelGraphCanvas } from '@/features/travel-planner/graph/TravelGraphCanvas';
import { InspectorDrawer } from '@/features/travel-planner/inspector/InspectorDrawer';

export function HomePage() {
  const [selectedNode, setSelectedNode] = useState<TravelNodeData | undefined>();
  const [selectedRoute, setSelectedRoute] = useState<'bangkok-phuket' | 'phuket-only'>('bangkok-phuket');

  return (
    <AppShell>
      <ChatPanel onSelectRoute={setSelectedRoute} />
      <Workspace>
        <Topbar>
          <TitleBlock><h1>Граф путешествия</h1><span>Самара → Таиланд · 1–10 сентября (±2 дня) · 1 чел.</span></TitleBlock>
          <TopActions><button><Filter size={14} /> Варианты маршрута</button><button><SlidersHorizontal size={14} /></button><button><MoreHorizontal size={17} /></button></TopActions>
        </Topbar>
        <Legend><span className="selected">Выбран</span><span className="candidate">Кандидат</span><span className="alternative">Альтернатива</span><span>Пунктир — необязательный шаг</span></Legend>
        <TravelGraphCanvas onNodeSelect={setSelectedNode} selectedRoute={selectedRoute} />
        <InspectorDrawer node={selectedNode} onClose={() => setSelectedNode(undefined)} onSelectRoute={setSelectedRoute} selectedRoute={selectedRoute} />
        <TripBar><span>1–10 сентября · 1 человек</span><i /> <span>2 города</span><i /> <b>от {selectedRoute === 'bangkok-phuket' ? '73 830' : '47 170'} ₽ на человека</b><button onClick={() => setSelectedNode({ title: 'Выбранный маршрут', kind: 'city', status: 'selected' })}>Посмотреть маршрут →</button></TripBar>
      </Workspace>
    </AppShell>
  );
}

const AppShell = styled.main`
  display: grid;
  grid-template-columns: 270px minmax(0, 1fr);
  height: 100vh;
  min-height: 680px;
  color: #202838;
  background: #f7f8fb;
`;
const Workspace = styled.section`
  position: relative;
  display: grid;
  grid-template-rows: 72px 36px minmax(0, 1fr);
  min-width: 0;
  padding-bottom: 0;
  overflow: hidden;
`;
const Topbar = styled.header`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 26px;
  border-bottom: 1px solid #e8ecf1;
  background: rgba(255,255,255,.94);
`;
const TitleBlock = styled.div`
  h1 { margin: 0; font-size: 18px; letter-spacing: -0.02em; }
  span { display: block; margin-top: 4px; color: #8590a1; font-size: 11px; }
`;
const TopActions = styled.div`
  display: flex; gap: 7px;
  button { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border: 1px solid #e2e7ed; border-radius: 9px; color: #566377; background: #fff; font: 650 11px inherit; cursor: pointer; }
`;
const Legend = styled.div`
  display: flex; align-items: center; gap: 18px; padding: 0 26px; border-bottom: 1px solid #edf0f3; color: #98a2b0; background: #fff; font-size: 10px;
  span::before { display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: #d3d9e1; content: ''; }
  .selected::before { background: #0eaf74; } .candidate::before { background: #146ff5; } .alternative::before { background: #afb8c4; }
`;
const TripBar = styled.footer`
  position: absolute; z-index: 20; bottom: 16px; left: 50%; display: flex; align-items: center; gap: 10px; padding: 7px 8px 7px 15px; border: 1px solid #e2e7ed; border-radius: 13px; color: #647186; background: rgba(255,255,255,.96); box-shadow: 0 10px 26px rgba(45, 62, 87, .13); font-size: 11px; transform: translateX(-50%);
  i { width: 3px; height: 3px; border-radius: 50%; background: #c5ccd6; } b { color: #27354a; white-space: nowrap; } button { padding: 10px 13px; border: 0; border-radius: 9px; color: #fff; background: #146ff5; font: 700 11px inherit; cursor: pointer; white-space: nowrap; }
`;
