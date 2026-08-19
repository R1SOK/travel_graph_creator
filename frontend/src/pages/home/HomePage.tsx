import { Filter, MoreHorizontal, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';

import { isBackendTravelGraph, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';
import { ChatPanel } from '@/features/travel-planner/chat/ChatPanel';
import { TravelGraphCanvas } from '@/features/travel-planner/graph/TravelGraphCanvas';
import { InspectorDrawer } from '@/features/travel-planner/inspector/InspectorDrawer';

export function HomePage() {
  const [selectedNode, setSelectedNode] = useState<TravelNodeData | undefined>();
  const [selectedTransport, setSelectedTransport] = useState<TransportEdgeData | undefined>();
  const [travelGraph, setTravelGraph] = useState<BackendTravelGraph>();
  const tripIntent = travelGraph?.extensions?.tripIntent;
  const travellers = travelGraph?.tripContext;
  const travellerCount = (travellers?.adults ?? 0) + (travellers?.children ?? 0) + (travellers?.infants ?? 0);
  const cityCount = new Set(
    travelGraph?.nodes
      .filter(node => node.type === 'city')
      .map(node => `${node.name.trim().toLocaleLowerCase('ru-RU')}:${node.country ?? ''}`),
  ).size;
  const dateLabel = [tripIntent?.startDate, tripIntent?.endDate].filter(Boolean).join(' — ');
  const title = tripIntent?.title || (travelGraph ? 'Ваше путешествие' : 'Новое путешествие');
  const subtitle = travelGraph
    ? [dateLabel, travellerCount ? `${travellerCount} чел.` : undefined].filter(Boolean).join(' · ')
    : 'Опишите поездку в чате — маршрут появится здесь';

  const updateGraph = (value: unknown) => {
    if (!isBackendTravelGraph(value)) return;
    setTravelGraph(value);
    setSelectedNode(undefined);
    setSelectedTransport(undefined);
  };

  return (
    <AppShell>
      <ChatPanel currentGraph={travelGraph ?? {}} onGraphUpdate={updateGraph} />
      <Workspace>
        <Topbar>
          <TitleBlock><h1>{title}</h1><span>{subtitle}</span></TitleBlock>
          <TopActions><button><Filter size={14} /> Варианты маршрута</button><button><SlidersHorizontal size={14} /></button><button><MoreHorizontal size={17} /></button></TopActions>
        </Topbar>
        <Legend><span className="selected">Выбран</span><span className="candidate">Кандидат</span><span className="alternative">Альтернатива</span><span>Пунктир — необязательный шаг</span></Legend>
        <TravelGraphCanvas
          graph={travelGraph}
          onNodeSelect={node => { setSelectedNode(node); setSelectedTransport(undefined); }}
          onEdgeSelect={transport => { setSelectedTransport(transport); setSelectedNode(undefined); }}
        />
        <InspectorDrawer
          node={selectedNode}
          transport={selectedTransport}
          onClose={() => { setSelectedNode(undefined); setSelectedTransport(undefined); }}
        />
        {travelGraph && <TripBar>
          <span>{dateLabel || 'Даты не указаны'}{travellerCount ? ` · ${travellerCount} чел.` : ''}</span><i />
          <span>{cityCount} городов</span><i />
          <b>Маршрут построен AI</b>
        </TripBar>}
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
  i { width: 3px; height: 3px; border-radius: 50%; background: #c5ccd6; } b { color: #27354a; white-space: nowrap; }
`;
