import { Check, ChevronRight, History, MessageCircle, Plus, Search, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';

import { isBackendTravelGraph, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { applyTransportDecision, refreshTransportData, type TransportChoice, type TransportDecision } from '@/domain/travel-graph/transportDecisions';
import { orderedStages, tripProgress, visibleTripGraph } from '@/domain/travel-graph/tripProgress';
import { projectBackendGraph } from '@/domain/travel-graph/graphAdapter';
import { setHotelChoice, type HotelChoice } from '@/domain/travel-graph/hotelDecisions';
import { apiClient } from '@/shared/api/client';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';
import { ChatPanel, initialMessages } from '@/features/travel-planner/chat/ChatPanel';
import type { TravelChatMessage } from '@/features/travel-planner/chat/api/travelChatStream';
import { TravelGraphCanvas } from '@/features/travel-planner/graph/TravelGraphCanvas';
import { InspectorDrawer } from '@/features/travel-planner/inspector/InspectorDrawer';

type SavedChat = { id: string; title: string; messages: Required<TravelChatMessage>[]; graph?: BackendTravelGraph };
const storageKey = 'travel-planner-chats-v1';
function loadChats(): SavedChat[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages)) : [];
  } catch { return []; }
}
function newChat(): SavedChat { return { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, title: 'Новая поездка', messages: initialMessages }; }

function prepareHotelSearch(graph: BackendTravelGraph, cityId: string) {
  const city = graph.nodes.find(node => node.type === 'city' && node.id === cityId);
  if (!city || city.type !== 'city') return undefined;
  const arrive = city.visit?.arriveOn;
  const depart = city.visit?.departOn;
  const nights = arrive && depart ? (Date.parse(`${depart}T00:00:00Z`) - Date.parse(`${arrive}T00:00:00Z`)) / 86400000 : 0;
  const missing: string[] = [];
  if (!Number.isInteger(nights) || nights < 1) missing.push('даты заезда и выезда');
  if (!graph.tripContext?.adults || graph.tripContext.adults < 1) missing.push('количество взрослых');
  if ((graph.tripContext?.children ?? 0) > (graph.tripContext?.childrenAges?.length ?? 0)) missing.push('возраст детей');
  const updated = missing.length ? graph : { ...graph, nodes: graph.nodes.map(node => node.id === cityId && node.type === 'city' ? { ...node, visit: { ...node.visit, nights } } : node) };
  return { graph: updated, city, missing };
}

export function HomePage() {
  const [chats, setChats] = useState<SavedChat[]>(() => [newChat()]);
  const [activeId, setActiveId] = useState(() => chats[0].id);
  const [messages, setMessages] = useState<Required<TravelChatMessage>[]>(() => chats[0].messages);
  const [streaming, setStreaming] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [restoredGraph, setRestoredGraph] = useState(true);
  const [exitingStageId, setExitingStageId] = useState<string>();
  const exitTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(exitTimer.current), []);
  const [pendingHotelCity, setPendingHotelCity] = useState<string>();
  const lastSearch = useRef<{ kind: 'transport' | 'hotels'; cityId?: string }>({ kind: 'transport' });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [selectedNode, setSelectedNode] = useState<TravelNodeData | undefined>();
  const [selectedTransport, setSelectedTransport] = useState<TransportEdgeData | undefined>();
  const [travelGraph, setTravelGraph] = useState<BackendTravelGraph | undefined>(() => chats[0].graph);
  const graphRef = useRef<BackendTravelGraph | undefined>(chats[0].graph);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchNotice, setSearchNotice] = useState('');
  const [showAviasales, setShowAviasales] = useState(false);
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      try {
        const { data } = await apiClient.get<SavedChat[]>('/v1/chats');
        const existing = new Set(data.map(chat => chat.id));
        const local = loadChats().filter(chat => !existing.has(chat.id));
        for (const chat of local) await apiClient.put(`/v1/chats/${encodeURIComponent(chat.id)}`, { title: chat.title, messages: chat.messages.filter(message => message.content), graph: chat.graph ?? null });
        const all = [...data, ...local];
        if (cancelled) return;
        const first = all[0] ?? newChat();
        setChats(all.length ? all : [first]); setActiveId(first.id); setMessages(first.messages);
        graphRef.current = first.graph; setTravelGraph(first.graph); setHistoryReady(true);
      } catch { if (!cancelled) setStorageError(true); }
    }
    void restore();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!historyReady) return;
    setChats(current => current.map(chat => chat.id === activeId ? { ...chat, messages: messages.filter(message => message.content), graph: travelGraph,
      title: travelGraph?.extensions?.tripIntent?.title || messages.find(message => message.role === 'user')?.content.slice(0, 55) || 'Новая поездка' } : chat));
  }, [activeId, messages, travelGraph, historyReady]);
  useEffect(() => {
    if (!historyReady) return;
    const timer = window.setTimeout(() => {
      const snapshot = chats;
      saveQueue.current = saveQueue.current.catch(() => {}).then(async () => {
        for (const chat of snapshot) await apiClient.put(`/v1/chats/${encodeURIComponent(chat.id)}`, { title: chat.title, messages: chat.messages.filter(message => message.content), graph: chat.graph ?? null });
        setStorageError(false);
      }).catch(() => { setStorageError(true); });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [chats, historyReady]);
  const openChat = (chat: SavedChat) => {
    if (streaming || searching) return;
    setActiveId(chat.id); setMessages(chat.messages); graphRef.current = chat.graph; setTravelGraph(chat.graph); setRestoredGraph(true);
    setSelectedNode(undefined); setSelectedTransport(undefined); setSearchError(''); setSearchNotice(''); setShowAviasales(false);
    window.clearTimeout(exitTimer.current); setExitingStageId(undefined);
    setPendingHotelCity(undefined);
  };
  const createChat = () => { const chat = newChat(); setChats(current => [chat, ...current]); openChat(chat); };
  const setGraph = useCallback((graph: BackendTravelGraph) => { graphRef.current = graph; setTravelGraph(graph); }, []);
  const search = useCallback(async (graph: BackendTravelGraph, kind: 'transport' | 'hotels', cityId?: string) => {
    lastSearch.current = { kind, cityId };
    setSearching(true); setSearchError(''); setSearchNotice('');
    try {
      const { data } = await apiClient.post<BackendTravelGraph>('/v1/travel/enrich', { graph, kind, city_id: cityId });
      if (graphRef.current === graph && isBackendTravelGraph(data)) {
        setGraph(data);
        const oldWarnings = graph.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === cityId).length ?? 0;
        const newWarnings = data.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === cityId).length ?? 0;
        if (kind === 'hotels' && newWarnings > oldWarnings) {
          setSearchError('Не удалось получить варианты проживания. Попробуйте ещё раз.');
        } else if (kind === 'hotels' && !data.nodes.some(node => node.type === 'hotel' && node.parentCityId === cityId)) {
          setSearchNotice('Проживание не найдено. Проверьте даты и число ночей.');
        }
      }
    } catch {
      if (graphRef.current === graph) setSearchError('Не удалось выполнить поиск. Попробуйте ещё раз.');
    } finally { setSearching(false); }
  }, [setGraph]);
  const handleHotelSearch = useCallback((cityId: string) => {
    const graph = graphRef.current;
    if (!graph || searching || streaming) return;
    const prepared = prepareHotelSearch(graph, cityId);
    if (!prepared) return;
    if (prepared.missing.length) {
      setPendingHotelCity(cityId);
      setMessages(current => [...current, { id: `hotel-clarification-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`, role: 'assistant', content: `Подберу проживание в городе ${prepared.city.name}.\n${prepared.missing.map(item => `[ВОПРОС] Укажите ${item} для проживания в городе ${prepared.city.name}?`).join('\n')}` }]);
      return;
    }
    setPendingHotelCity(undefined);
    setGraph(prepared.graph);
    void search(prepared.graph, 'hotels', cityId);
  }, [searching, streaming, search, setGraph]);
  useEffect(() => {
    if (!pendingHotelCity || streaming || searching || !travelGraph) return;
    const prepared = prepareHotelSearch(travelGraph, pendingHotelCity);
    if (!prepared || prepared.missing.length) return;
    setPendingHotelCity(undefined);
    setGraph(prepared.graph);
    void search(prepared.graph, 'hotels', pendingHotelCity);
  }, [pendingHotelCity, streaming, searching, travelGraph, search, setGraph]);
  const handleDecision = useCallback((choice: TransportChoice, decision: TransportDecision) => {
    const current = graphRef.current;
    if (!current || searching) return;
    let next = applyTransportDecision(current, choice, decision);
    if (next === current) return;
    window.clearTimeout(exitTimer.current);
    if (decision === 'confirm' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setExitingStageId(choice.stageId);
      exitTimer.current = window.setTimeout(() => setExitingStageId(undefined), 380);
    } else setExitingStageId(undefined);
    const oldChoice = current.selections.transport.find(item => item.stageId === choice.stageId);
    const changed = oldChoice && (decision !== 'confirm' || oldChoice.optionId !== choice.optionId || oldChoice.edgeId !== choice.edgeId);
    if (changed) {
      const stages = orderedStages(current);
      const index = stages.findIndex(stage => stage.id === choice.stageId);
      const later = new Set(stages.slice(index + 1).map(stage => stage.id));
      next = { ...next, nodes: next.nodes.filter(node => node.type !== 'hotel'),
        edges: next.edges.filter(edge => !later.has(edge.stageId)),
        extensions: { ...next.extensions, aviasalesPrices: Object.fromEntries(Object.entries(next.extensions?.aviasalesPrices ?? {}).filter(([stageId]) => !later.has(stageId))) },
        selections: { transport: next.selections.transport.filter(item => !later.has(item.stageId)), hotels: [] } };
    }
    setGraph(next);
    if (decision === 'confirm' && tripProgress(next).nextIndex >= 0) void search(next, 'transport');
  }, [searching, search, setGraph]);
  const handleHotelDecision = useCallback((choice: HotelChoice, selected: boolean) => {
    const graph = graphRef.current;
    if (!graph || searching) return;
    setGraph(setHotelChoice(graph, choice, selected));
    setSelectedNode(current => current?.hotelChoice?.hotelNodeId === choice.hotelNodeId
      ? { ...current, status: selected ? 'selected' : 'candidate' } : current);
  }, [searching, setGraph]);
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
  const aviasales = Object.entries(travelGraph?.extensions?.aviasalesPrices ?? {});
  const visibleGraph = useMemo(() => travelGraph ? visibleTripGraph(travelGraph) : undefined, [travelGraph]);
  const handleNodeSelect = useCallback((node: TravelNodeData) => { setSelectedNode(node); setSelectedTransport(undefined); }, []);
  const handleEdgeSelect = useCallback((transport: TransportEdgeData) => { setSelectedTransport(transport); setSelectedNode(undefined); }, []);
  const currentTransport = selectedTransport?.choice && visibleGraph
    ? projectBackendGraph(visibleGraph).edges.find(edge =>
        edge.data?.choice?.stageId === selectedTransport.choice?.stageId
        && edge.data?.choice?.edgeId === selectedTransport.choice?.edgeId
        && edge.data?.choice?.optionId === selectedTransport.choice?.optionId)?.data
    : undefined;
  const currentNode = selectedNode?.nodeId && visibleGraph
    ? projectBackendGraph(visibleGraph).nodes.find(node => node.id === selectedNode.nodeId)?.data
    : undefined;
  const activeChat = chats.find(chat => chat.id === activeId);
  const filteredChats = chats.filter(chat => `${chat.title} ${chat.messages.filter(message => message.role === 'user').map(message => message.content).join(' ')}`.toLocaleLowerCase('ru-RU').includes(historyQuery.trim().toLocaleLowerCase('ru-RU')));

  const updateGraph = (value: unknown) => {
    if (!isBackendTravelGraph(value)) return;
    setRestoredGraph(false);
    setGraph(value);
    setSelectedNode(undefined);
    setSelectedTransport(undefined);
  };

  return (
    <AppShell>
      <Sidebar><ChatHistory>
        <HistoryHeading><span>ВАШИ ПОЕЗДКИ</span><button aria-label="Новая поездка" title="Новая поездка" disabled={!historyReady || streaming || searching} onClick={createChat}><Plus size={18} /></button></HistoryHeading>
        <Dialog.Root open={historyOpen} onOpenChange={open => { setHistoryOpen(open); if (!open) setHistoryQuery(''); }}>
          <Dialog.Trigger asChild><HistoryTrigger disabled={!historyReady || streaming || searching}><span className="history-icon"><History size={17} /></span><span className="history-current"><small>История поездок</small><strong>{activeChat?.title || 'Новая поездка'}</strong></span><ChevronRight size={16} aria-hidden="true" /></HistoryTrigger></Dialog.Trigger>
          <Dialog.Portal>
            <HistoryOverlay />
            <HistoryDialog>
              <HistoryDialogHeader><div><Dialog.Title>История поездок</Dialog.Title><Dialog.Description>Вернитесь к переписке и продолжите планирование</Dialog.Description></div><Dialog.Close asChild><button className="close" aria-label="Закрыть историю"><X size={20} /></button></Dialog.Close></HistoryDialogHeader>
              <HistorySearch><Search size={18} aria-hidden="true" /><input aria-label="Поиск по истории поездок" placeholder="Поиск по поездкам и сообщениям" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} /></HistorySearch>
              <HistoryList aria-label="Сохранённые поездки">
                {filteredChats.length === 0 ? <HistoryEmpty>Ничего не найдено. Попробуйте изменить запрос.</HistoryEmpty> : filteredChats.map(chat => {
                  const preview = [...chat.messages].reverse().find(message => message.role === 'user' && message.content)?.content;
                  const active = chat.id === activeId;
                  return <HistoryItem key={chat.id} type="button" $active={active} onClick={() => { openChat(chat); setHistoryOpen(false); setHistoryQuery(''); }}><span className="item-icon"><MessageCircle size={18} /></span><span className="item-text"><strong>{chat.title}</strong><span>{preview || 'Начните планировать путешествие'}</span></span>{active ? <span className="current"><Check size={14} /> Текущая</span> : <ChevronRight className="item-arrow" size={17} aria-hidden="true" />}</HistoryItem>;
                })}
              </HistoryList>
              <HistoryDialogFooter><button onClick={() => { createChat(); setHistoryOpen(false); setHistoryQuery(''); }}><Plus size={17} /> Новая поездка</button></HistoryDialogFooter>
            </HistoryDialog>
          </Dialog.Portal>
        </Dialog.Root>
        {storageError && <span role="alert">История недоступна или не сохранена на сервере. Проверьте соединение.</span>}</ChatHistory>
      <ChatPanel key={activeId} currentGraph={travelGraph ?? {}} onGraphUpdate={updateGraph} messages={messages} onMessagesChange={setMessages} onStreamingChange={setStreaming} disabled={!historyReady} /></Sidebar>
      <Workspace>
        <Topbar>
          <TitleBlock><h1>{title}</h1><span>{subtitle}</span></TitleBlock>
        </Topbar>
        <Legend><span className="selected">Выбран</span><span className="candidate">Кандидат</span><span className="alternative">Альтернатива</span><span>× Отклонён</span><span>Пунктир — необязательный или отклонённый</span></Legend>
        <TravelGraphCanvas
          key={activeId}
          graph={visibleGraph}
          animateInitial={!restoredGraph}
          exitingStageId={exitingStageId}
          onDecision={handleDecision}
          onHotelDecision={handleHotelDecision}
          onHotelSearch={handleHotelSearch}
          hotelDecisionDisabled={searching || streaming}
          onNodeSelect={handleNodeSelect}
          onEdgeSelect={handleEdgeSelect}
        />
        <InspectorDrawer
          node={currentNode ?? selectedNode}
          transport={selectedTransport ? refreshTransportData(currentTransport ?? selectedTransport, travelGraph) : undefined}
          onDecision={handleDecision}
          onHotelDecision={handleHotelDecision}
          onClose={() => { setSelectedNode(undefined); setSelectedTransport(undefined); }}
        />
        {showAviasales && aviasales.length > 0 && <AviasalesPanel aria-label="Цены Aviasales">
          <header><strong>Aviasales</strong><button onClick={() => setShowAviasales(false)} aria-label="Закрыть цены Aviasales">×</button></header>
          <p>Ориентир из кэша за одного взрослого в экономе. Цена и наличие для вашей группы уточняются на Aviasales.</p>
          {aviasales.map(([stageId, data]) => <section key={stageId}>
            <h3>{data.origin} → {data.destination}</h3>
            {data.offers.length === 0 ? <p>На эту дату цен в кэше нет.</p> : data.offers.map((offer, index) => <article key={`${stageId}-${index}`}>
              <strong>{new Intl.NumberFormat('ru-RU').format(offer.price)} {offer.currency === 'RUB' ? '₽' : offer.currency}</strong>
              <span>{[offer.departureAt?.slice(0, 10), offer.airline, typeof offer.transfers === 'number' ? `пересадок: ${offer.transfers}` : ''].filter(Boolean).join(' · ')}</span>
              <a href={offer.url} target="_blank" rel="noopener noreferrer">Проверить на Aviasales ↗</a>
            </article>)}
          </section>)}
        </AviasalesPanel>}
        {travelGraph && <TripBar>
          <span>{dateLabel || 'Даты не указаны'}{travellerCount ? ` · ${travellerCount} чел.` : ''}</span><i />
          <span>{cityCount} городов</span><i />
          <b>Выбрано {new Set(travelGraph.selections.transport.map(selection => selection.stageId)).size} из {travelGraph.stages.length} этапов</b>
          {searching && <span role="status">Ищем варианты…</span>}
          {travelGraph.meta?.warnings?.some(warning => warning.code === 'aviasales_provider_unavailable') && <span role="status">Aviasales временно недоступен</span>}
          {!searching && searchNotice && <span role="status">{searchNotice}</span>}
          {!searching && searchError && <><span role="alert">{searchError}</span><button onClick={() => void search(travelGraph, lastSearch.current.kind, lastSearch.current.cityId)}>Повторить</button></>}
          {aviasales.length > 0 && <button onClick={() => setShowAviasales(open => !open)}>Цены Aviasales</button>}
          {!searching && !tripProgress(travelGraph).complete && tripProgress(travelGraph).nextIndex >= 0 && !travelGraph.edges.some(edge => edge.stageId === tripProgress(travelGraph).stages[tripProgress(travelGraph).nextIndex]?.id) && <button onClick={() => void search(travelGraph, 'transport')}>Искать следующий этап</button>}
        </TripBar>}
      </Workspace>
    </AppShell>
  );
}

const AppShell = styled.main`
  display: grid;
  grid-template-columns: clamp(270px, 40vw, 450px) minmax(0, 1fr);
  height: 100vh;
  min-height: 680px;
  color: #202838;
  background: #f7f8fb;
`;
const Sidebar = styled.div`display: flex; flex-direction: column; min-height: 0; background: white;`;
const ChatHistory = styled.div`
  display: grid; gap: 8px; padding: 14px 14px 0;
  > span[role='alert'] { color: #a33; font-size: 12px; }
  button:disabled { opacity: .5; cursor: not-allowed; }
`;
const HistoryHeading = styled.div`
  display: flex; align-items: center; justify-content: space-between; color: #718096; font-size: 10px; font-weight: 750; letter-spacing: .08em;
  button { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid #e3eaf3; border-radius: 9px; color: #146ff5; background: #fff; cursor: pointer; }
`;
const HistoryTrigger = styled.button`
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px; border: 1px solid #e3eaf3; border-radius: 12px; color: #75849a; background: #f9fbfe; text-align: left; cursor: pointer;
  &:hover:not(:disabled) { border-color: #b6d2fb; background: #f2f7ff; }
  .history-icon { display: grid; place-items: center; flex: 0 0 36px; height: 36px; border-radius: 10px; color: #146ff5; background: #e8f1ff; }
  .history-current { display: grid; gap: 3px; flex: 1; min-width: 0; }
  small { font-size: 11px; color: #718096; }
  strong { overflow: hidden; color: #27354a; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
`;
const HistoryOverlay = styled(Dialog.Overlay)`position: fixed; inset: 0; z-index: 100; background: rgba(25, 38, 57, .38);`;
const HistoryDialog = styled(Dialog.Content)`
  position: fixed; z-index: 101; top: 50%; left: 50%; display: flex; flex-direction: column; width: min(520px, calc(100vw - 32px)); max-height: min(680px, calc(100dvh - 32px)); border: 1px solid #e3eaf3; border-radius: 20px; background: #fff; box-shadow: 0 24px 70px rgba(28, 44, 69, .22); transform: translate(-50%, -50%); overflow: hidden;
  button:focus-visible, input:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;
const HistoryDialogHeader = styled.header`
  display: flex; justify-content: space-between; gap: 16px; padding: 24px 24px 18px;
  h2 { margin: 0; color: #202b3d; font-size: 21px; letter-spacing: -.025em; }
  p { margin: 6px 0 0; color: #66758a; font-size: 13px; line-height: 1.4; }
  .close { display: grid; place-items: center; flex: 0 0 36px; height: 36px; border: 0; border-radius: 9px; color: #607087; background: #f4f6f9; cursor: pointer; }
`;
const HistorySearch = styled.label`
  display: flex; align-items: center; gap: 10px; margin: 0 24px 16px; padding: 0 13px; min-height: 44px; border: 1px solid #dfe7f1; border-radius: 11px; color: #738399; background: #fafbfd;
  &:focus-within { border-color: #8dbaff; }
  input { width: 100%; min-width: 0; border: 0; outline: 0; color: #27354a; background: transparent; font: inherit; font-size: 13px; }
`;
const HistoryList = styled.div`min-height: 100px; overflow-y: auto; padding: 0 16px 12px;`;
const HistoryItem = styled.button<{ $active: boolean }>`
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px; border: 1px solid ${({ $active }) => $active ? '#cce0ff' : 'transparent'}; border-radius: 12px; background: ${({ $active }) => $active ? '#f2f7ff' : '#fff'}; text-align: left; cursor: pointer;
  &:hover { background: #f4f8fe; }
  .item-icon { display: grid; place-items: center; flex: 0 0 40px; height: 40px; border-radius: 11px; color: #146ff5; background: #e9f2ff; }
  .item-text { display: grid; gap: 5px; flex: 1; min-width: 0; }
  .item-text strong, .item-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-text strong { color: #27354a; font-size: 13px; }
  .item-text > span { color: #718096; font-size: 12px; }
  .current { display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; color: #0756c9; font-size: 11px; font-weight: 700; }
  .item-arrow { flex-shrink: 0; color: #94a1b2; }
`;
const HistoryEmpty = styled.p`margin: 0; padding: 32px 12px; color: #66758a; font-size: 13px; text-align: center;`;
const HistoryDialogFooter = styled.footer`
  padding: 16px 24px; border-top: 1px solid #edf1f6;
  button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 42px; padding: 0 15px; border: 0; border-radius: 10px; color: white; background: #146ff5; font-size: 13px; font-weight: 700; cursor: pointer; }
  button:hover { background: #075edc; }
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
  gap: 16px;
  padding: 0 26px;
  border-bottom: 1px solid #e8ecf1;
  background: rgba(255,255,255,.94);
`;
const TitleBlock = styled.div`
  min-width: 0;

  h1, span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h1 { margin: 0; font-size: 18px; letter-spacing: -0.02em; }
  span { display: block; margin-top: 4px; color: #8590a1; font-size: 11px; }
`;
const Legend = styled.div`
  display: flex; align-items: center; gap: 18px; padding: 0 26px; border-bottom: 1px solid #edf0f3; color: #98a2b0; background: #fff; font-size: 10px;
  span::before { display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: #d3d9e1; content: ''; }
  .selected::before { background: #0eaf74; } .candidate::before { background: #146ff5; } .alternative::before { background: #afb8c4; }
`;
const TripBar = styled.footer`
  position: absolute; z-index: 20; bottom: 16px; left: 50%; display: flex; align-items: center; gap: 10px; padding: 7px 8px 7px 15px; border: 1px solid #e2e7ed; border-radius: 13px; color: #647186; background: rgba(255,255,255,.96); box-shadow: 0 10px 26px rgba(45, 62, 87, .13); font-size: 11px; transform: translateX(-50%);
  i { width: 3px; height: 3px; border-radius: 50%; background: #c5ccd6; } b { color: #27354a; white-space: nowrap; }
  button { border: 0; border-radius: 8px; padding: 9px 12px; background: #146ff5; color: white; font: inherit; cursor: pointer; white-space: nowrap; }
`;
const AviasalesPanel = styled.aside`
  position: absolute; z-index: 21; right: 16px; top: 120px; width: min(320px, calc(100% - 32px));
  max-height: calc(100% - 200px); overflow-y: auto; padding: 16px; border: 1px solid #d8e3f1;
  border-radius: 14px; background: white; box-shadow: 0 10px 30px #24384d26; color: #27354a;
  header { display: flex; justify-content: space-between; align-items: center; }
  header button { border: 0; background: transparent; font-size: 22px; cursor: pointer; }
  p, span { color: #56677c; font-size: 12px; line-height: 1.45; }
  h3 { font-size: 13px; } article { display: grid; gap: 5px; padding: 10px 0; border-top: 1px solid #edf0f3; }
  a { font-size: 12px; color: #0756c9; }
`;
