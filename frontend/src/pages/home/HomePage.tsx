import { themeForGraph, themeNames, type TravelTheme } from '@/features/travel-planner/vibe/themes';
import { inferReturnDate } from '@/domain/travel-graph/returnDate';
import { DateCalendar } from '@/features/travel-planner/graph/DateCalendar';
import { TravelIcon } from '@/features/travel-planner/vibe/TravelIcon';
import { Check, ChevronRight, History, Map as MapIcon, MessageCircle, Plane, Plus, Search, Trash2, X } from 'lucide-react';
import { isAxiosError } from 'axios';
import { Dialog, Popover } from 'radix-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { useSearchParams } from 'react-router-dom';
import { Checkout } from '@/features/travel-planner/checkout/Checkout';
import { checkoutKey } from '@/features/travel-planner/checkout/useCheckout';
import { VibeDialog } from '@/features/travel-planner/vibe/VibeDialog';
import { examples, type ExampleTripIdea } from '@/features/travel-planner/vibe/examples';
import { preparedTrip, preparedTripMessage } from '@/features/travel-planner/vibe/preparedTrips';
import type { OpenVibe } from '@/features/travel-planner/vibe/VibeStarter';
import vibeCss from '@/features/travel-planner/vibe/vibe.module.css';
import { editTripVibe, setTripVibe, toggleActivity, savedActivities, destinations, vibeContext, fitsTrip, withIdea, type TripIdea } from '@/domain/travel-graph/vibe';
import type { VibeContent } from '@/domain/travel-graph/backendGraph';
import type { CheckoutItem } from '@/domain/travel-graph/checkout';

import { hasRenderableRoute, isBackendTravelGraph, type BackendHotelNode, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { applyTransportDecision, refreshTransportData, type TransportChoice, type TransportDecision } from '@/domain/travel-graph/transportDecisions';
import { activeRoute, selectRoute, selectedRouteOption, tripProgress, visibleTripGraph } from '@/domain/travel-graph/tripProgress';
import { projectBackendGraph } from '@/domain/travel-graph/graphAdapter';
import { setHotelChoice, type HotelChoice } from '@/domain/travel-graph/hotelDecisions';
import { curatedOffers, moreOffers } from '@/domain/travel-graph/offerSelection';
import { addCityConnection, reconcileConcurrentDecisions, reconcileManualEdits, releaseDeletedCitiesForRequest, removeCity, setCityConfirmed } from '@/domain/travel-graph/manualEdits';
import { apiClient } from '@/shared/api/client';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';
import { ChatPanel, initialMessages, type ChatPanelHandle } from '@/features/travel-planner/chat/ChatPanel';
import type { TravelChatMessage } from '@/features/travel-planner/chat/api/travelChatStream';
import { TravelGraphCanvas } from '@/features/travel-planner/graph/TravelGraphCanvas';
import { InspectorDrawer } from '@/features/travel-planner/inspector/InspectorDrawer';

type SavedChat = { id: string; title: string; messages: Required<TravelChatMessage>[]; graph?: BackendTravelGraph | null };
type SavedRevision = { chat: SavedChat; revision: number };
type ServerChat = SavedChat & { revision: number };
const chatUrl = (id: string) => `/v1/chats/${encodeURIComponent(id)}`;
const isConflict = (error: unknown) => isAxiosError(error) && error.response?.status === 409;
async function saveSnapshot(chat: SavedChat, revision?: number) {
  const { data } = await apiClient.put<{ revision: number }>(chatUrl(chat.id), {
    title: chat.title, messages: chat.messages, graph: chat.graph ?? null, revision,
  });
  return data.revision;
}

const storageKey = 'travel-planner-chats-v1';
function loadChats(): SavedChat[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages)) : [];
  } catch { return []; }
}
function clearLegacyChats(ids: Set<string>) {
  try {
    const local = loadChats();
    const remaining = local.filter(chat => !ids.has(chat.id));
    if (remaining.length !== local.length) localStorage.setItem(storageKey, JSON.stringify(remaining));
  } catch {
    // The server snapshot is already saved even if the browser blocks storage.
  }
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
  const chatRef = useRef<ChatPanelHandle>(null);
  const newTripIdea = useRef<{ idea: TripIdea; wishes: string }>();
  useEffect(() => {
    const pending = newTripIdea.current;
    if (!pending) return;
    // Let the new chat mount (including StrictMode's effect teardown) before starting its stream.
    const timer = window.setTimeout(() => {
      newTripIdea.current = undefined;
      chatRef.current?.applyIdea(pending.idea, pending.wishes);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeId]);
  const [cityAction, setCityAction] = useState<{ cityId: string; name: string }>();
  const [cityActionText, setCityActionText] = useState('');
  const cityAnchor = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const lastSearch = useRef<{ kind: 'transport' | 'hotels'; cityId?: string; hotelPage?: number }>({ kind: 'transport' });
  const [vibeOptions, openVibe] = useState<Parameters<OpenVibe>[0]>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const initialCheckout = useRef(params.get('checkout'));
  const checkoutOpen = params.get('checkout') === activeId;
  const checkoutButton = useRef<HTMLButtonElement>(null);
  const closeCheckout = () => {
    const next = new URLSearchParams(params);
    next.delete('checkout');
    setParams(next, { replace: true });
    setMobileView('route');
    checkoutButton.current?.focus();
  };
  const [historyQuery, setHistoryQuery] = useState('');
  const [animateEntry, setAnimateEntry] = useState(false);
  const [mobileView, setMobileView] = useState<'chat' | 'route'>('chat');
  const welcomeHistoryRef = useRef<HTMLButtonElement>(null);
  const deletedChats = useRef(new Set<string>());
  const savedRevisions = useRef(new Map<string, SavedRevision>());
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [copyingConflict, setCopyingConflict] = useState(false);
  const [copyError, setCopyError] = useState<string>();
  const latestChats = useRef(chats);
  const latestActiveId = useRef(activeId);
  useEffect(() => {
    latestChats.current = chats;
    latestActiveId.current = activeId;
  }, [chats, activeId]);
  const blockedSaves = useRef(new Set<string>());
  const flagConflict = (id: string) => {
    blockedSaves.current.add(id);
    setConflicts(current => current.includes(id) ? current : [...current, id]);
  };
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [selectedNode, setSelectedNode] = useState<TravelNodeData | undefined>();
  const [selectedTransport, setSelectedTransport] = useState<TransportEdgeData | undefined>();
  const [dateStageId, setDateStageId] = useState<string>();
  const [highlightedChoice, setHighlightedChoice] = useState<TransportChoice | undefined>();
  const [pinnedPreview, setPinnedPreview] = useState<{ choice: TransportChoice; transport: TransportEdgeData }>();
  const [inspectorWidth, setInspectorWidth] = useState(0);
  const [welcomeTheme, setWelcomeTheme] = useState<TravelTheme>('sea');
  const [chatWidth, setChatWidth] = useState(() => Math.max(340, Math.min(420, window.innerWidth * 0.3)));
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const chatResizeStart = useRef<{ x: number; width: number }>();
  useEffect(() => { const update = () => setWindowWidth(window.innerWidth); window.addEventListener('resize', update); return () => window.removeEventListener('resize', update); }, []);
  const maxChatWidth = Math.max(300, Math.min(720, windowWidth - 320));
  const visibleChatWidth = Math.max(300, Math.min(chatWidth, maxChatWidth));
  const resizeChat = (width: number) => setChatWidth(Math.max(300, Math.min(maxChatWidth, width)));

  const [travelGraph, setTravelGraph] = useState<BackendTravelGraph | undefined>(() => chats[0].graph ?? undefined);
  const graphRef = useRef<BackendTravelGraph | undefined>(chats[0].graph ?? undefined);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchNotice, setSearchNotice] = useState('');
  const [showAviasales, setShowAviasales] = useState(false);
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      try {
        const { data } = await apiClient.get<ServerChat[]>('/v1/chats');
        if (cancelled) return;
        savedRevisions.current = new Map(data.map(chat => [chat.id, { chat, revision: chat.revision }]));
        const local = loadChats().filter(chat => !savedRevisions.current.has(chat.id))
          .map(chat => ({ ...chat, messages: chat.messages.filter(message => message.content) }));
        clearLegacyChats(new Set(savedRevisions.current.keys()));
        const all = [...data, ...local];
        const first = all.find(chat => chat.id === initialCheckout.current) ?? all[0] ?? newChat();
        if (first.id === initialCheckout.current) setMobileView('route');
        setChats(all.length ? all : [first]); setActiveId(first.id); setMessages(first.messages);
        graphRef.current = first.graph ?? undefined; setTravelGraph(first.graph ?? undefined); setHistoryReady(true);
      } catch {
        if (!cancelled) {
          setStorageError(true);
          setHistoryReady(true);
        }
      }
    }
    void restore();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!historyReady) return;
    const visibleMessages = messages.filter(message => message.content);
    setChats(current => {
      const active = current.find(chat => chat.id === activeId);
      if (!active || ((active.graph ?? undefined) === travelGraph && active.messages.length === visibleMessages.length
        && active.messages.every((message, index) => message === visibleMessages[index]))) return current;
      const title = travelGraph?.extensions?.tripIntent?.title || visibleMessages.find(message => message.role === 'user')?.content.slice(0, 55) || 'Новая поездка';
      return current.map(chat => chat === active ? { ...chat, messages: visibleMessages, graph: travelGraph, title } : chat);
    });
  }, [activeId, messages, travelGraph, historyReady]);
  useEffect(() => {
    if (!historyReady) return;
    const timer = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        for (const chat of latestChats.current) {
          const saved = savedRevisions.current.get(chat.id);
          if (deletedChats.current.has(chat.id) || blockedSaves.current.has(chat.id) || saved?.chat === chat
            || (!saved && !chat.graph && !chat.messages.some(message => message.role === 'user'))) continue;
          try {
            const revision = await saveSnapshot(chat, saved?.revision);
            savedRevisions.current.set(chat.id, { chat, revision });
            if (!saved) clearLegacyChats(new Set([chat.id]));
            setStorageError(false);
          } catch (error) {
            if (isConflict(error)) flagConflict(chat.id);
            else setStorageError(true);
          }
        }
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [chats, historyReady]);
  const openChat = (chat: SavedChat) => {
    if (searching) return;
    if (streaming) chatRef.current?.cancel();
    openVibe(undefined);
    setActiveId(chat.id); setMessages(chat.messages); graphRef.current = chat.graph ?? undefined; setTravelGraph(chat.graph ?? undefined); setRestoredGraph(true);
    setSelectedNode(undefined); setSelectedTransport(undefined); setHighlightedChoice(undefined); setPinnedPreview(undefined); setCityAction(undefined); setSearchError(''); setSearchNotice(''); setShowAviasales(false);
    window.clearTimeout(exitTimer.current); setExitingStageId(undefined);
    setPendingHotelCity(undefined);
    setAnimateEntry(false); setMobileView('chat');
  };
  const createChat = () => { const chat = newChat(); setChats(current => [chat, ...current]); openChat(chat); };
  const saveConflictCopy = async (chat: SavedChat) => {
    setCopyingConflict(true);
    setCopyError(undefined);
    try {
      const copy = { ...newChat(), title: chat.title, messages: chat.messages, graph: chat.graph };
      const revision = await saveSnapshot(copy);
      savedRevisions.current.set(copy.id, { chat: copy, revision });
      if (latestChats.current.find(item => item.id === chat.id) !== chat) {
        setChats(current => [copy, ...current]);
        return;
      }

      setChats(current => [copy, ...current.filter(item => item.id !== chat.id)]);
      setConflicts(current => current.filter(id => id !== chat.id));
      if (chat.id === latestActiveId.current) openChat(copy);

      // The old ID stays blocked until queued writes can see the new baseline.
      const response = await apiClient.get<ServerChat[]>('/v1/chats').catch(() => {
        setStorageError(true);
        return undefined;
      });
      const latest = response?.data.find(item => item.id === chat.id);
      if (latest) {
        savedRevisions.current.set(latest.id, { chat: latest, revision: latest.revision });
        setChats(current => [...current, latest]);
      }
      if (response) setStorageError(false);
    } catch {
      setCopyError(chat.id);
    } finally {
      setCopyingConflict(false);
    }
  };
  useEffect(() => {
    for (const chat of chats) {
      if (!conflicts.includes(chat.id) && savedRevisions.current.get(chat.id)?.chat === chat) {
        blockedSaves.current.delete(chat.id);
      }
    }
  }, [chats, conflicts]);
  const deleteChat = async (chat: SavedChat) => {
    if (!window.confirm(`Удалить поездку «${chat.title}»?`)) return;
    deletedChats.current.add(chat.id);
    try {
      await saveQueue.current;
      const saved = savedRevisions.current.get(chat.id);
      if (saved) await apiClient.delete(chatUrl(chat.id), { params: { revision: saved.revision } });
      try { localStorage.removeItem(checkoutKey(chat.id)); } catch { /* Browser storage is optional. */ }
      clearLegacyChats(new Set([chat.id]));
      const remaining = chats.filter(item => item.id !== chat.id);
      const next = remaining[0] ?? newChat();
      setChats(current => {
        const kept = current.filter(item => item.id !== chat.id);
        return kept.length ? kept : [next];
      });
      if (chat.id === activeId) openChat(next);
      setStorageError(false);
    } catch (error) {
      deletedChats.current.delete(chat.id);
      if (isConflict(error)) flagConflict(chat.id);
      else setStorageError(true);
    }
  };
  const setGraph = useCallback((graph: BackendTravelGraph) => { graphRef.current = graph; setTravelGraph(graph); }, []);
  const openPreparedTrip = (idea: ExampleTripIdea, createNew = false) => {
    if (streaming || searching) return;
    const graph = preparedTrip(idea);
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    const additions: Required<TravelChatMessage>[] = [
      { id: `example-user-${id}`, role: 'user', content: `Выбираю «${idea.title}»: ${idea.cities.join(' → ')}.` },
      { id: `example-assistant-${id}`, role: 'assistant', content: preparedTripMessage(idea) },
    ];
    openVibe(undefined);
    if (createNew) {
      const chat = { ...newChat(), title: graph.extensions?.tripIntent?.title || idea.title, graph, messages: [...initialMessages, ...additions] };
      setChats(current => [chat, ...current]);
      openChat(chat);
    } else {
      if (!hasRenderableRoute(graphRef.current)) chatRef.current?.prepareGraphTransition();
      setMessages(current => [...current, ...additions]);
      setGraph(graph);
      setSelectedNode(undefined); setSelectedTransport(undefined); setHighlightedChoice(undefined); setPinnedPreview(undefined);
      setCityAction(undefined); setSearchError(''); setSearchNotice(''); setShowAviasales(false);
      setRestoredGraph(true);
      setAnimateEntry(true);
    }
    setMobileView('route');
  };
  const handleCityRemove = useCallback((cityId: string) => {
    const graph = graphRef.current;
    if (!graph) return;
    const city = graph.nodes.find(node => node.type === 'city' && node.id === cityId);
    if (!city) return;
    const next = removeCity(graph, cityId);
    if (next === graph) return;
    setGraph(next); setSelectedNode(undefined); setSelectedTransport(undefined); setHighlightedChoice(undefined); setPinnedPreview(undefined); setCityAction(undefined);
    setPendingHotelCity(current => current === cityId ? undefined : current);
    setSearchNotice(`${city.name} удалён из маршрута. Связанные варианты обновлены.`);
  }, [setGraph]);
  const handleCityConfirm = useCallback((cityId: string, confirmed: boolean) => {
    const graph = graphRef.current;
    if (graph) setGraph(setCityConfirmed(graph, cityId, confirmed));
  }, [setGraph]);
  const handleConnectCities = useCallback((fromId: string, toId: string) => {
    const graph = graphRef.current;
    if (!graph) return;
    const next = addCityConnection(graph, fromId, toId);
    setCityAction(undefined);
    if (next === graph) { setSearchNotice('Такая связь уже есть в маршруте.'); return; }
    const stage = next.stages.find(item => item.fromCityNodeId === fromId && item.toCityNodeId === toId);
    setGraph(next); setSearchNotice(stage?.departureDate ? `Связь добавлена. Можно искать варианты на ${stage.departureDate}.` : 'Связь добавлена. Укажите дату отправления для поиска билетов.');
  }, [setGraph]);
  const handleCityHandleClick = useCallback((cityId: string, anchor: DOMRect) => {
    const city = graphRef.current?.nodes.find(node => node.type === 'city' && node.id === cityId);
    if (!city) return;
    cityAnchor.current = { getBoundingClientRect: () => anchor };
    setCityActionText(''); setCityAction({ cityId, name: city.name });
  }, []);
  const search = useCallback(async (graph: BackendTravelGraph, kind: 'transport' | 'hotels', cityId?: string, hotelPage = 1) => {
    const route = activeRoute(graph);
    if (route.pending || (cityId && !route.cityIds.has(cityId))) {
      setSearchNotice(route.pending ? 'Сначала выберите ветку маршрута.' : 'Город вне выбранной ветки маршрута.');
      return;
    }
    lastSearch.current = { kind, cityId, hotelPage };
    setSearching(true); setSearchError(''); setSearchNotice('');
    try {
      const { data } = await apiClient.post<BackendTravelGraph>('/v1/travel/enrich', { graph, kind, city_id: cityId, hotel_page: hotelPage }, { timeout: 120000 });
      if (graphRef.current === graph && isBackendTravelGraph(data)) {
        setGraph(data);
        const oldWarnings = graph.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === cityId).length ?? 0;
        const newWarnings = data.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === cityId).length ?? 0;
        if (kind === 'hotels' && newWarnings > oldWarnings) {
          setSearchError('Не удалось получить варианты проживания. Попробуйте ещё раз.');
        } else if (kind === 'hotels' && !data.nodes.some(node => node.type === 'hotel' && node.parentCityId === cityId)) {
          setSearchNotice('Проживание не найдено. Проверьте даты и число ночей.');
        } else if (kind === 'hotels' && hotelPage > 1 && data.nodes.filter(node => node.type === 'hotel' && node.parentCityId === cityId).length <= graph.nodes.filter(node => node.type === 'hotel' && node.parentCityId === cityId).length) {
          setSearchNotice('Больше вариантов проживания не найдено.');
        } else if (kind === 'transport') {
          const progress = tripProgress(data);
          const stageId = progress.stages[progress.nextIndex]?.id;
          const warningBefore = graph.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === stageId).length ?? 0;
          const warningAfter = data.meta?.warnings?.filter(warning => warning.code === 'tutu_provider_unavailable' && warning.entityId === stageId).length ?? 0;
          if (warningAfter > warningBefore) setSearchError('Поиск временно недоступен. Попробуйте ещё раз.');
          else if (stageId && !data.edges.some(edge => edge.stageId === stageId && edge.options.length > 0)) setSearchNotice('Варианты не найдены. Попробуйте изменить даты или условия поиска.');
        }
      }
    } catch {
      if (graphRef.current === graph) setSearchError('Не удалось выполнить поиск. Попробуйте ещё раз.');
    } finally { setSearching(false); }
  }, [setGraph]);
  useEffect(() => {
    if (!travelGraph || searching || streaming) return;
    const next = inferReturnDate(travelGraph);
    if (next === travelGraph) return;
    setGraph(next);
    const progress = tripProgress(next);
    const stage = progress.stages[progress.nextIndex];
    if (progress.selectedCount > 0 && stage?.id === next.extensions?.inferredReturnStageId && !next.edges.some(edge => edge.stageId === stage.id)) {
      void search(next, 'transport');
    }
  }, [travelGraph, searching, streaming, search, setGraph]);
  const handleHotelSearch = useCallback((cityId: string) => {
    const graph = graphRef.current;
    if (!graph || searching || streaming) return;
    const route = activeRoute(graph);
    if (route.pending || !route.cityIds.has(cityId)) {
      setSearchNotice(route.pending ? 'Сначала выберите ветку маршрута.' : 'Город вне выбранной ветки маршрута.');
      return;
    }
    const prepared = prepareHotelSearch(graph, cityId);
    if (!prepared) return;
    const cityNode = projectBackendGraph(graph).nodes.find(node => node.id === cityId)?.data;
    if (cityNode) { setSelectedNode(cityNode); setSelectedTransport(undefined); }
    if (prepared.missing.length) {
      setPendingHotelCity(cityId);
      setMobileView('chat');
      setMessages(current => [...current, { id: `hotel-clarification-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`, role: 'assistant', content: `Подберу проживание в городе ${prepared.city.name}.\n${prepared.missing.map(item => `[ВОПРОС] Укажите ${item} для проживания в городе ${prepared.city.name}?`).join('\n')}` }]);
      return;
    }
    setPendingHotelCity(undefined);
    setGraph(prepared.graph);
    void search(prepared.graph, 'hotels', cityId);
  }, [searching, streaming, search, setGraph]);
  useEffect(() => {
    if (!pendingHotelCity || streaming || searching || !travelGraph) return;
    const route = activeRoute(travelGraph);
    if (route.pending || !route.cityIds.has(pendingHotelCity)) return;
    const prepared = prepareHotelSearch(travelGraph, pendingHotelCity);
    if (!prepared || prepared.missing.length) return;
    setPendingHotelCity(undefined);
    setGraph(prepared.graph);
    void search(prepared.graph, 'hotels', pendingHotelCity);
  }, [pendingHotelCity, streaming, searching, travelGraph, search, setGraph]);
  const handleDecision = useCallback((choice: TransportChoice, decision: TransportDecision) => {
    const current = graphRef.current;
    if (!current || searching) return;
    const route = activeRoute(current);
    if (!route.stages.some(stage => stage.id === choice.stageId)) return;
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
      const stages = route.stages;
      const index = stages.findIndex(stage => stage.id === choice.stageId);
      const later = new Set(stages.slice(index + 1).map(stage => stage.id));
      next = { ...next, nodes: next.nodes.filter(node => node.type !== 'hotel' || !route.cityIds.has(node.parentCityId)),
        edges: next.edges.filter(edge => !later.has(edge.stageId)),
        extensions: { ...next.extensions, aviasalesPrices: Object.fromEntries(Object.entries(next.extensions?.aviasalesPrices ?? {}).filter(([stageId]) => !later.has(stageId))) },
        selections: { ...next.selections, transport: next.selections.transport.filter(item => !later.has(item.stageId)),
          hotels: next.selections.hotels.filter(item => !route.cityIds.has(item.cityNodeId)) } };
    }
    next = inferReturnDate(next);
    setGraph(next);
    if (decision === 'confirm' && tripProgress(next).nextIndex >= 0) void search(next, 'transport');
    if (decision === 'reject') {
      const options = next.edges.filter(edge => edge.stageId === choice.stageId && edge.availability !== 'unavailable').flatMap(edge => edge.options.map(option => ({ stageId: edge.stageId, edgeId: edge.id, optionId: option.id })));
      if (options.length && options.every(option => next.extensions?.rejectedTransportOptions?.some(item => item.stageId === option.stageId && item.edgeId === option.edgeId && item.optionId === option.optionId))) {
        setSearchNotice('Ищем другие варианты…');
        void search(next, 'transport');
      }
    }
  }, [searching, search, setGraph]);
  const handleHotelDecision = useCallback((choice: HotelChoice, selected: boolean) => {
    const graph = graphRef.current;
    if (!graph || searching) return;
    if (!activeRoute(graph).cityIds.has(choice.cityNodeId)) return;
    setGraph(setHotelChoice(graph, choice, selected));
    setSelectedNode(current => current?.hotelChoice?.hotelNodeId === choice.hotelNodeId
      ? { ...current, status: selected ? 'selected' : 'candidate' } : current);
  }, [searching, setGraph]);
  const loadMoreOffers = useCallback((stageId: string, similar?: TransportChoice) => {
    const graph = graphRef.current;
    if (!graph || searching) return;
    if (!activeRoute(graph).stages.some(stage => stage.id === stageId)) return;
    const before = curatedOffers(graph, stageId);
    const ids = moreOffers(graph, stageId, similar);
    if (ids.length <= before.visible.length) { setSearchNotice(similar ? 'Похожих вариантов среди загруженных больше нет.' : 'Больше загруженных вариантов нет.'); return; }
    setSearchNotice('');
    setGraph({ ...graph, extensions: { ...graph.extensions, visibleTransportOptions: { ...graph.extensions?.visibleTransportOptions, [stageId]: ids } } });
  }, [searching, setGraph]);
  const handleFindSimilar = useCallback((choice: TransportChoice) => loadMoreOffers(choice.stageId, choice), [loadMoreOffers]);
  const tripIntent = travelGraph?.extensions?.tripIntent;
  const travellers = travelGraph?.tripContext;
  const travellerCount = (travellers?.adults ?? 0) + (travellers?.children ?? 0) + (travellers?.infants ?? 0);
  const progress = useMemo(() => travelGraph && tripProgress(travelGraph), [travelGraph]);
  const routeGroups = travelGraph?.extensions?.routeChoiceGroups ?? [];
  const cityCount = new Set(
    travelGraph?.nodes
      .filter(node => node.type === 'city')
      .filter(node => progress?.pending || progress?.cityIds.has(node.id))
      .map(node => `${node.name.trim().toLocaleLowerCase('ru-RU')}:${node.country ?? ''}`),
  ).size;
  const dateLabel = [tripIntent?.startDate, tripIntent?.endDate].filter(Boolean).join(' — ');
  const title = tripIntent?.title || (travelGraph ? 'Ваше путешествие' : 'Новое путешествие');
  const nextStage = progress && progress.stages[progress.nextIndex];
  const subtitle = travelGraph
    ? [dateLabel, travellerCount ? `${travellerCount} чел.` : undefined].filter(Boolean).join(' · ')
    : 'Опишите поездку в чате — маршрут появится здесь';
  const aviasales = Object.entries(travelGraph?.extensions?.aviasalesPrices ?? {})
    .filter(([id]) => progress?.stages.some(stage => stage.id === id));
  const visibleGraph = useMemo(() => travelGraph ? visibleTripGraph(travelGraph) : undefined, [travelGraph]);
  const handleNodeSelect = useCallback((node: TravelNodeData) => { setSelectedNode(node); setSelectedTransport(undefined); setHighlightedChoice(undefined); setPinnedPreview(undefined); }, []);
  const handleEdgeSelect = useCallback((transport: TransportEdgeData) => { const stage = graphRef.current?.stages.find(item => item.id === transport.stageId); if (stage && !stage.departureDate) { setDateStageId(stage.id); return; } setSelectedTransport(transport); setSelectedNode(undefined); setHighlightedChoice(undefined); setPinnedPreview(undefined); }, []);
  function editCheckoutItem(item: CheckoutItem) {
    if (!travelGraph) return;
    closeCheckout();
    setSelectedNode(undefined);
    setSelectedTransport(undefined);
    setPinnedPreview(undefined);
    setHighlightedChoice(undefined);
    const projection = projectBackendGraph(travelGraph);
    if (item.type === 'hotel') {
      const node = projection.nodes.find(n => n.id === item.target);
      if (item.problem && item.selected) handleHotelSearch(item.target);
      else if (node) handleNodeSelect(node.data);
      return;
    }
    const edge = projection.edges.find(e => e.data?.choice?.stageId === item.target);
    if (edge?.data && !(item.problem && item.selected)) {
      handleEdgeSelect(edge.data);
      return;
    }
    // A vanished choice must not keep the progressive search on a later stage.
    const next = { ...travelGraph, selections: { ...travelGraph.selections,
      transport: travelGraph.selections.transport.filter(t => t.stageId !== item.target) } };
    if (item.selected) setGraph(next);
    const nextProgress = tripProgress(next);
    const stage = nextProgress.stages[nextProgress.nextIndex];
    if (stage?.id !== item.target) setSearchNotice('Сначала выберите билет на предыдущем этапе.');
    else if (!stage.departureDate) {
      setMobileView('chat');
      setMessages(current => [...current, { id: 'checkout-date-' + Date.now(), role: 'assistant',
        content: '[ВОПРОС] Когда вы планируете отправиться по маршруту «' + item.title + '»?' }]);
    } else void search(next, 'transport');
  }
  function changeRoute(groupId: string, optionId: string | null) {
    const current = graphRef.current;
    if (!current || searching || streaming) return;
    const next = selectRoute(current, groupId, optionId);
    if (next === current) return;
    setGraph(next);
    if (checkoutOpen) closeCheckout();
    setSelectedNode(undefined); setSelectedTransport(undefined);
    setHighlightedChoice(undefined); setPinnedPreview(undefined); setCityAction(undefined);
    setPendingHotelCity(undefined); setExitingStageId(undefined); setShowAviasales(false);
    setSearchError(''); setSearchNotice('');
  }
  const selectedInInspectorStage = visibleGraph?.selections.transport.find(choice => choice.stageId === selectedTransport?.choice?.stageId && choice.edgeId === selectedTransport.choice.edgeId);
  const inspectedChoice = selectedInInspectorStage ?? selectedTransport?.choice;
  const currentTransport = selectedTransport?.choice && visibleGraph
    ? projectBackendGraph(visibleGraph).edges.find(edge =>
        edge.data?.choice?.stageId === inspectedChoice?.stageId
        && edge.data?.choice?.edgeId === inspectedChoice?.edgeId
        && edge.data?.choice?.optionId === inspectedChoice?.optionId)?.data
    : undefined;
  const currentNode = selectedNode?.nodeId && visibleGraph
    ? projectBackendGraph(visibleGraph).nodes.find(node => node.id === selectedNode.nodeId)?.data
    : undefined;
  const inspectedCityId = ['city', 'origin'].includes((currentNode ?? selectedNode)?.kind ?? '') ? (currentNode ?? selectedNode)?.nodeId : undefined;
  const cityHotels = visibleGraph?.nodes.filter((node): node is BackendHotelNode => node.type === 'hotel' && node.parentCityId === inspectedCityId) ?? [];
  const hotelPage = inspectedCityId ? travelGraph?.extensions?.hotelSearchPages?.[inspectedCityId] : undefined;
  const activeChat = chats.find(chat => chat.id === activeId);
  const savedCount = travelGraph ? savedActivities(travelGraph).length : 0;
  const showLocal = () => openVibe({ saved: !!savedCount, tab: travelGraph && destinations(travelGraph).length ? 'local' : 'ideas' });
  const isCentered = !hasRenderableRoute(travelGraph);
  const isWelcome = isCentered && !messages.some(message => message.role === 'user');
  const filteredChats = chats.filter(chat => `${chat.title} ${chat.messages.filter(message => message.role === 'user').map(message => message.content).join(' ')}`.toLocaleLowerCase('ru-RU').includes(historyQuery.trim().toLocaleLowerCase('ru-RU')));

  const updateGraph = (value: unknown, requestedGraph: BackendTravelGraph | Record<string, unknown>) => {
    if (!isBackendTravelGraph(value)) return;
    setRestoredGraph(false);
    const current = graphRef.current;
    const manual = reconcileManualEdits(value, current);
    const updated = reconcileConcurrentDecisions(manual, current, isBackendTravelGraph(requestedGraph) ? requestedGraph : undefined);
    if (!hasRenderableRoute(current) && hasRenderableRoute(updated)) {
      chatRef.current?.prepareGraphTransition();
      setAnimateEntry(true);
      setMobileView('route');
    }
    setGraph(updated);
    setSelectedNode(undefined);
    setSelectedTransport(undefined);
    setHighlightedChoice(undefined);
    setPinnedPreview(undefined);
  };

  const colorTheme = travelGraph ? themeForGraph(travelGraph) : welcomeTheme;
  const themePicker = <ThemePicker><span>Цвет</span><select aria-label="Цветовая тема поездки" disabled={streaming || searching} value={colorTheme} onChange={event => {
    const theme = event.target.value as TravelTheme;
    if (travelGraph) setGraph({ ...travelGraph, extensions: { ...travelGraph.extensions, colorTheme: theme } });
    else setWelcomeTheme(theme);
  }}>{Object.entries(themeNames).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></ThemePicker>;

  return (
    <AppShell $chatWidth={visibleChatWidth} data-travel-theme={colorTheme}>
      {conflicts.length > 0 && <SaveConflict role="alert">
        {chats.filter(chat => conflicts.includes(chat.id)).map(chat => <div key={chat.id}>
          <span>«{chat.title}» изменилась в другой вкладке. Ваши правки пока остаются в этой вкладке.</span>
          {copyError === chat.id && <span>Не удалось сохранить копию. Попробуйте ещё раз.</span>}
          <button type="button" disabled={streaming || searching || copyingConflict} onClick={() => void saveConflictCopy(chat)}>{copyingConflict ? 'Сохраняем…' : 'Сохранить копию'}</button>
        </div>)}
      </SaveConflict>}
      {isCentered && <WelcomeBackdrop aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /></WelcomeBackdrop>}
      {isCentered && <WelcomeHeader>
        {themePicker}
        {!isWelcome && <button type="button" disabled={!historyReady || searching} onClick={createChat}><Plus size={17} aria-hidden="true" /> Новая поездка</button>}
        <button ref={welcomeHistoryRef} type="button" disabled={!historyReady || searching} onClick={() => setHistoryOpen(true)}><History size={17} aria-hidden="true" /> <span>Мои поездки</span></button>
      </WelcomeHeader>}
      {!isCentered && <MobileTabs aria-label="Разделы путешествия">
        <button type="button" aria-pressed={mobileView === 'chat'} onClick={() => setMobileView('chat')}><MessageCircle size={17} aria-hidden="true" /> Чат</button>
        <button type="button" aria-pressed={mobileView === 'route'} onClick={() => setMobileView('route')}><MapIcon size={17} aria-hidden="true" /> Маршрут{travelGraph && <i aria-hidden="true" />}</button>
      </MobileTabs>}
      <Sidebar id="travel-chat-panel" $welcome={isCentered} $animate={animateEntry} $mobileView={mobileView}><ChatHistory $welcome={isCentered} aria-hidden={isCentered}>
        <HistoryHeading><span>ВАШИ ПОЕЗДКИ</span><button aria-label="Новая поездка" title="Новая поездка" disabled={!historyReady || streaming || searching} onClick={createChat}><Plus size={18} /></button></HistoryHeading>
        <Dialog.Root open={historyOpen} onOpenChange={open => { setHistoryOpen(open); if (!open) setHistoryQuery(''); }}>
          <Dialog.Trigger asChild><HistoryTrigger disabled={!historyReady || streaming || searching}><span className="history-icon"><History size={17} /></span><span className="history-current"><small>История поездок</small><strong>{activeChat?.title || 'Новая поездка'}</strong></span><ChevronRight size={16} aria-hidden="true" /></HistoryTrigger></Dialog.Trigger>
          <Dialog.Portal>
            <HistoryOverlay />
            <HistoryDialog onCloseAutoFocus={event => { if (isCentered) { event.preventDefault(); welcomeHistoryRef.current?.focus(); } }}>
              <HistoryDialogHeader><div><Dialog.Title>История поездок</Dialog.Title><Dialog.Description>Вернитесь к переписке и продолжите планирование</Dialog.Description></div><Dialog.Close asChild><button className="close" aria-label="Закрыть историю"><X size={20} /></button></Dialog.Close></HistoryDialogHeader>
              <HistorySearch><Search size={18} aria-hidden="true" /><input aria-label="Поиск по истории поездок" placeholder="Поиск по поездкам и сообщениям" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} /></HistorySearch>
              <HistoryList aria-label="Сохранённые поездки">
                {filteredChats.length === 0 ? <HistoryEmpty>Ничего не найдено. Попробуйте изменить запрос.</HistoryEmpty> : filteredChats.map(chat => {
                  const preview = [...chat.messages].reverse().find(message => message.role === 'user' && message.content)?.content;
                  const active = chat.id === activeId;
                  const saved = chat.graph ? savedActivities(chat.graph).length : 0;
                  return <div key={chat.id} style={{ display: "flex", alignItems: "center" }}><HistoryItem type="button" $active={active} onClick={() => { openChat(chat); setHistoryOpen(false); setHistoryQuery(''); }}><span className="item-icon"><MessageCircle size={18} /></span><span className="item-text"><strong>{chat.title}</strong><span>{preview || 'Начните планировать путешествие'}</span></span>{active ? <span className="current"><Check size={14} /> Текущая</span> : <ChevronRight className="item-arrow" size={17} aria-hidden="true" />}</HistoryItem>
                    {saved > 0 && <button type="button" className={vibeCss.launch} aria-label={`Открыть сохранённые места — ${chat.title}`} onClick={() => {
                      openChat(chat);
                      setHistoryOpen(false);
                      setHistoryQuery('');
                      openVibe({ tab: 'local', saved: true });
                    }}><TravelIcon size={15}/>{saved}</button>}
                    <button type="button" disabled={blockedSaves.current.has(chat.id)} aria-label={`Удалить поездку ${chat.title}`} title="Удалить поездку" onClick={() => void deleteChat(chat)} style={{ border: 0, background: "transparent", color: "#718096", cursor: "pointer", padding: 10 }}><Trash2 size={17} /></button></div>;
                })}
              </HistoryList>
              <HistoryDialogFooter><button onClick={() => { createChat(); setHistoryOpen(false); setHistoryQuery(''); }}><Plus size={17} /> Новая поездка</button></HistoryDialogFooter>
            </HistoryDialog>
          </Dialog.Portal>
        </Dialog.Root>
        {storageError && <span role="alert">История недоступна или не сохранена на сервере. Проверьте соединение.</span>}</ChatHistory>
      <ChatPanel onOpenVibe={openVibe} onChooseExample={idea => openPreparedTrip(idea)} ref={chatRef} key={activeId} currentGraph={travelGraph ?? {}} onGraphUpdate={updateGraph} prepareRequestGraph={message => { const graph = graphRef.current; if (!graph) return {}; const next = releaseDeletedCitiesForRequest(graph, message); if (next !== graph) setGraph(next); return next; }} messages={messages} onMessagesChange={setMessages} onStreamingChange={setStreaming} onVibeConfirm={() => {
        const graph = graphRef.current; const vibe = graph?.extensions?.vibe;
        if (graph && vibe && !streaming && !searching) setGraph(setTripVibe(graph, { ...vibe, status: 'confirmed' }));
      }} onVibeEdit={(content: VibeContent) => {
        const graph = graphRef.current;
        if (graph && !streaming && !searching) setGraph(editTripVibe(graph, content));
      }} centered={isCentered} welcome={isWelcome} disabled={!historyReady || searching} />
        {!isCentered && <ChatResizeHandle role="separator" tabIndex={0} aria-label="Изменить ширину чата" aria-controls="travel-chat-panel" aria-orientation="vertical" aria-valuemin={300} aria-valuemax={maxChatWidth} aria-valuenow={Math.round(visibleChatWidth)}
          onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.focus(); chatResizeStart.current = { x: event.clientX, width: visibleChatWidth }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={event => { if (chatResizeStart.current) resizeChat(chatResizeStart.current.width + event.clientX - chatResizeStart.current.x); }}
          onPointerUp={() => { chatResizeStart.current = undefined; }} onPointerCancel={() => { chatResizeStart.current = undefined; }} onLostPointerCapture={() => { chatResizeStart.current = undefined; }}
          onKeyDown={event => { const step = event.shiftKey ? 48 : 16; if (event.key === 'ArrowLeft') resizeChat(visibleChatWidth - step); else if (event.key === 'ArrowRight') resizeChat(visibleChatWidth + step); else if (event.key === 'Home') resizeChat(300); else if (event.key === 'End') resizeChat(maxChatWidth); else return; event.preventDefault(); }} />}
      </Sidebar>
      <Workspace $welcome={isCentered} $mobileView={mobileView}>
        <Topbar>
          <TitleBlock><h1>{title}</h1><span>{subtitle}</span></TitleBlock>
          <div className="topbar-actions">{themePicker}<button className={vibeCss.launch} onClick={showLocal} disabled={streaming || searching}><TravelIcon size={16}/> Вайб{savedCount ? ' · ' + savedCount : ''}</button></div>
        </Topbar>
        {(streaming || searching) && <WorkStatus $hasGraph={Boolean(travelGraph)} role="status" aria-live="polite"><span className="flight" aria-hidden="true"><i /><Plane size={20} /></span><span>{searching ? 'Ищем варианты поездки' : 'Планируем маршрут'}</span></WorkStatus>}
        <TravelGraphCanvas
          key={activeId}
          graph={visibleGraph}
          planning={streaming || searching}
          animateInitial={!restoredGraph}
          exitingStageId={exitingStageId}
          highlightedChoice={pinnedPreview?.choice ?? highlightedChoice}
          fitHighlightedChoice={Boolean(pinnedPreview)}
          inspectorWidth={inspectorWidth}
          onDecision={handleDecision}
          onFindSimilar={handleFindSimilar}
          onHotelDecision={handleHotelDecision}
          onHotelSearch={handleHotelSearch}
          onCityRemove={handleCityRemove}
          onCityConfirm={handleCityConfirm}
          onCityHandleClick={handleCityHandleClick}
          onConnectCities={handleConnectCities}
          hotelDecisionDisabled={searching || streaming}
          onNodeSelect={handleNodeSelect}
          onEdgeSelect={handleEdgeSelect}
        />
        <Popover.Root open={Boolean(cityAction)} onOpenChange={open => { if (!open) setCityAction(undefined); }}>
          <Popover.Anchor virtualRef={cityAnchor} />
          <Popover.Portal><CityActionPopup side="right" align="start" sideOffset={10} aria-label={`Действие для города ${cityAction?.name ?? ''}`}>
            <form onSubmit={event => { event.preventDefault(); const text = cityActionText.trim(); if (!cityAction || !text || streaming || searching) return; chatRef.current?.sendMessage(`Для города ${cityAction.name}: ${text}`); setCityAction(undefined); setMobileView('chat'); }}>
              <strong>Что добавить к маршруту?</strong><span>Город: {cityAction?.name}</span>
              <textarea aria-label="Запрос для города" placeholder="Например, добавь ещё один город" value={cityActionText} onChange={event => setCityActionText(event.target.value)} rows={3} />
              <button type="submit" disabled={!cityActionText.trim() || streaming || searching}>Отправить запрос</button>
            </form>
          </CityActionPopup></Popover.Portal>
        </Popover.Root>
        <InspectorDrawer
          node={currentNode ?? selectedNode}
          transport={selectedTransport ? refreshTransportData(currentTransport ?? selectedTransport, travelGraph) : undefined}
          onDecision={handleDecision}
          onHotelDecision={handleHotelDecision}
          hotels={cityHotels}
          selectedHotelId={travelGraph?.selections.hotels.find(item => item.cityNodeId === inspectedCityId)?.hotelNodeId}
          hotelHasMore={hotelPage?.hasMore ?? cityHotels.length > 0}
          hotelSearching={searching || streaming}
          onHotelSearch={handleHotelSearch}
          onLoadMoreHotels={cityId => { const graph = graphRef.current; if (graph && !searching && !streaming) void search(graph, 'hotels', cityId, (graph.extensions?.hotelSearchPages?.[cityId]?.page ?? 0) + 1); }}
          onHighlightChange={setHighlightedChoice}
          onWidthChange={setInspectorWidth}
          onShowOnGraph={choice => { if (selectedTransport) { setPinnedPreview({ choice, transport: selectedTransport }); setSelectedTransport(undefined); setHighlightedChoice(undefined); } }}
          onClose={() => { setSelectedNode(undefined); setSelectedTransport(undefined); setHighlightedChoice(undefined); }}
        />
        {pinnedPreview && <PreviewBanner aria-label="Просмотр варианта на схеме"><span>Подсвечен вариант билета</span><button type="button" onClick={() => { setSelectedTransport(pinnedPreview.transport); setPinnedPreview(undefined); setHighlightedChoice(undefined); }}>К билетам</button><button type="button" className="dismiss" aria-label="Убрать подсветку" onClick={() => { setPinnedPreview(undefined); setHighlightedChoice(undefined); }}><X size={16} aria-hidden="true" /></button></PreviewBanner>}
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
        {travelGraph && <TripBar $inspectorWidth={inspectorWidth}>
          <span>{dateLabel || 'Даты не указаны'}{travellerCount ? ` · ${travellerCount} чел.` : ''}</span><i />
          <span>{cityCount} городов</span><i />
          {routeGroups.length > 0 && <RouteChoices>
            {routeGroups.map((group, index) => {
              const selected = selectedRouteOption(travelGraph, group.id);
              return <label key={group.id}>
                {group.label || `Ветка маршрута ${routeGroups.length > 1 ? index + 1 : ''}`.trim()}
                <select value={selected === undefined ? '' : selected === null ? 'skip' : `option:${selected}`}
                  disabled={searching || streaming} onChange={event => {
                    const value = event.currentTarget.value;
                    changeRoute(group.id, value === 'skip' ? null : value.slice('option:'.length));
                  }}>
                  <option value="" disabled>Выберите ветку</option>
                  {group.options.map((option, optionIndex) => <option key={option.id} value={`option:${option.id}`}
                    disabled={!option.stageIds.every(id => travelGraph.stages.some(stage => stage.id === id))}>
                    {option.label || `Вариант ${optionIndex + 1}`}
                  </option>)}
                  {group.required === false && <option value="skip">Пропустить эту часть</option>}
                </select>
              </label>;
            })}
          </RouteChoices>}
          {progress?.pending
            ? <b role="status">{progress.conflict ? 'Эти ветки несовместимы. Измените один из вариантов.' : 'Выберите ветку для поиска и оформления'}</b>
            : <b>Выбрано {progress?.selectedCount ?? 0} из {progress?.stages.length ?? 0} этапов</b>}
          {!progress?.pending && ((progress?.stages.length ?? 0) > 0 || visibleGraph?.nodes.some(n => n.type === 'hotel')) && <button ref={checkoutButton} onClick={() => {
            const next = new URLSearchParams(params);
            next.set('checkout', activeId);
            setParams(next);
          }}>Перейти к оформлению</button>}
          {searching && <span role="status">Ищем варианты…</span>}
          {travelGraph.meta?.warnings?.some(warning => warning.code === 'aviasales_provider_unavailable' && progress?.stages.some(stage => stage.id === warning.entityId)) && <span role="status">Aviasales временно недоступен</span>}
          {!searching && searchNotice && <span role="status">{searchNotice}</span>}
          {!searching && nextStage && travelGraph.edges.some(edge => edge.stageId === nextStage.id && (edge.sourceMeta?.partial || edge.sourceMeta?.hasMore)) && <span role="status">Показана часть предложений: не все страницы загружены</span>}
          {!searching && searchError && <><span role="alert">{searchError}</span><button onClick={() => void search(travelGraph, lastSearch.current.kind, lastSearch.current.cityId, lastSearch.current.hotelPage)}>Повторить</button></>}
          {aviasales.length > 0 && <button onClick={() => setShowAviasales(open => !open)}>Цены Aviasales</button>}
          {!searching && !streaming && nextStage && curatedOffers(travelGraph, nextStage.id).remaining.length > 0 && <button onClick={() => loadMoreOffers(nextStage.id)}>Загрузить ещё варианты</button>}
          {!searching && !streaming && nextStage && travelGraph.edges.some(edge => edge.stageId === nextStage.id && edge.options.length > 0) && <button onClick={() => void search(travelGraph, 'transport')}>Обновить варианты</button>}
          {!searching && !streaming && nextStage && !travelGraph.edges.some(edge => edge.stageId === nextStage.id) && (nextStage.departureDate ? <button onClick={() => void search(travelGraph, 'transport')}>Искать следующий этап</button> : <><span role="status">Для поиска нужна дата отправления</span><button className="date-needed" onClick={() => setDateStageId(nextStage.id)}>Указать дату</button></>)}
        </TripBar>}
        {checkoutOpen && travelGraph && visibleGraph && !progress?.pending && <Checkout onVibe={showLocal} key={'checkout-' + activeId} chat={activeId} graph={visibleGraph}
          title={title} people={travellerCount} busy={searching || streaming} onClose={closeCheckout} onEdit={editCheckoutItem}
          onReplace={choice => setGraph(applyTransportDecision(travelGraph, choice, 'confirm'))} />}
      </Workspace>
      {dateStageId && travelGraph && <DateCalendar title={travelGraph.stages.find(stage => stage.id === dateStageId)?.label || 'Дата отправления'} onClose={() => setDateStageId(undefined)} onSelect={date => {
        const graph = graphRef.current;
        if (!graph) return;
        const draft = graph.extensions?.planningDraft;
        const planningDraft = draft && typeof draft === 'object' && !Array.isArray(draft) ? draft as Record<string, unknown> : undefined;
        const draftStages = planningDraft?.stages;
        const next = { ...graph, stages: graph.stages.map(stage => stage.id === dateStageId ? { ...stage, departureDate: date } : stage),
          edges: graph.edges.filter(edge => edge.stageId !== dateStageId),
          selections: { ...graph.selections, transport: graph.selections.transport.filter(item => item.stageId !== dateStageId) },
          extensions: { ...graph.extensions, ...(planningDraft && Array.isArray(draftStages) ? { planningDraft: { ...planningDraft, stages: draftStages.map(stage => stage && typeof stage === 'object' && stage.id === dateStageId ? { ...stage, departureDate: date } : stage) } } : {}) } };
        const dated = inferReturnDate(next);
        setGraph(dated); setDateStageId(undefined); setSelectedTransport(undefined);
        if (tripProgress(dated).stages[tripProgress(dated).nextIndex]?.id === dateStageId) void search(dated, 'transport');
      }} />}
      {vibeOptions && <VibeDialog options={vibeOptions} graph={travelGraph} key={activeId}
        busy={searching || streaming} context={vibeContext(travelGraph, messages.filter(m => m.role === 'user').map(m => m.content))}
        onClose={() => openVibe(undefined)}
        onApply={(idea, wishes) => {
          const graph = graphRef.current;
          const locked = graph && (graph.selections.hotels.length || graph.selections.transport.length);
          if (locked && fitsTrip(graph, idea)) {
            setGraph(withIdea(graph, idea));
            openVibe({ tab: 'local' });
            return;
          }
          const example = !wishes.trim() ? examples.find(item => item === idea) : undefined;
          if (checkoutOpen) closeCheckout();
          openVibe(undefined);
          if (example) {
            openPreparedTrip(example, Boolean(locked));
          } else if (locked) {
            newTripIdea.current = { idea, wishes };
            createChat();
          } else {
            setMobileView('chat');
            chatRef.current?.applyIdea(idea, wishes);
          }
        }}
        onSave={activity => {
          const graph = graphRef.current;
          if (graph && !searching && !streaming) setGraph(toggleActivity(graph, activity));
        }}
      />}
    </AppShell>
  );
}

const SaveConflict = styled.div`
  position: absolute;
  z-index: 20;
  top: 8px;
  inset-inline: max(8px, calc((100% - 560px) / 2));
  padding: 12px;
  border: 1px solid #ca9b56;
  border-radius: 10px;
  color: #573715;
  background: #fff3df;
  font-size: 13px;
  > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  button { padding: 5px 8px; border: 1px solid currentColor; border-radius: 6px; background: white; color: inherit; }
`;
const AppShell = styled.main<{ $chatWidth: number }>`
  @media (prefers-reduced-motion: no-preference) {
    @keyframes settle-bar { from { opacity: 0; translate: 0 6px; } }
    header button, nav button, footer button { transition: transform 200ms cubic-bezier(.2,.8,.2,1); }
    header button:active, nav button:active, footer button:active { transform: scale(.97); }
    nav button[aria-pressed=true], footer button, footer [role=status] { animation: settle-bar 240ms cubic-bezier(.2,.8,.2,1); }
  }
  --theme-accent: #116ce8; --theme-accent-end: #00bfae; --theme-ink: #153b55;
  --theme-background: linear-gradient(125deg,#d9f9ff 0%,#d1fff1 48%,#fff0cc 100%);
  &[data-travel-theme='sunset'] { --theme-accent: #c52b54; --theme-accent-end: #ed791e; --theme-ink: #472946; --theme-background: radial-gradient(ellipse at 91% 8%,rgba(255,131,45,.58),transparent 59%),radial-gradient(ellipse at 12% 90%,rgba(255,75,111,.34),transparent 58%),linear-gradient(145deg,#ffe6d0,#ffd5e1 65%,#eee1ff); }
  &[data-travel-theme='snow'] { --theme-accent: #175ad4; --theme-accent-end: #23a9e8; --theme-ink: #12385b; --theme-background: radial-gradient(ellipse at 90% 8%,#3aacf45c,transparent 58%),linear-gradient(130deg,#d9efff,#e6f8ff 48%,#fff); }
  &[data-travel-theme='forest'] { --theme-accent: #176f49; --theme-accent-end: #52a848; --theme-ink: #173d30; --theme-background: radial-gradient(ellipse at 12% 10%,#48b66957,transparent 57%),radial-gradient(ellipse at 95% 85%,#ebb94c3b,transparent 56%),linear-gradient(135deg,#e1f4dd,#f5fae7); }
  &[data-travel-theme='citrus'] { --theme-accent: #c4471c; --theme-accent-end: #f4a51c; --theme-ink: #40342c; --theme-background: linear-gradient(155deg,#ffe5a0,#fff1c8 50%,#ffd3b8); }
  position: relative;
  display: grid;
  grid-template-columns: ${props => props.$chatWidth}px minmax(0, 1fr);
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  color: #202838;
  background: #f7f8fb;
  @media (max-width: 760px) { display: block; }
`;
const WelcomeBackdrop = styled.div`
  position: absolute; inset: 0; overflow: hidden; pointer-events: none;
  background: var(--theme-background);
  &::before { position: absolute; inset: 0; content: ''; opacity: .5; background-image: radial-gradient(#bdcfe7 1px, transparent 1px); background-size: 30px 30px; mask-image: radial-gradient(ellipse at center, transparent 15%, #000 100%); }
  .orbit { position: absolute; width: min(68vw, 850px); height: min(68vw, 850px); border: 1px solid #dce9f8; border-radius: 50%; }
  @media (prefers-reduced-motion: no-preference) {
    .orbit::after { content: ''; position: absolute; inset: -4px; background: radial-gradient(circle at 85% 85%, #97c4ff 0 4px, transparent 5px), radial-gradient(circle at 15% 15%, #97c4ff 0 4px, transparent 5px); animation: orbit-drift 65s linear infinite; }
    .orbit-two::after { animation-direction: reverse; animation-delay: -8s; }
    @keyframes orbit-drift { to { transform: rotate(360deg); } }
  }
  .orbit-one { left: -28%; top: -33%; }
  .orbit-two { right: -27%; bottom: -47%; }
`;
const ThemePicker = styled.label`
  display: inline-flex; align-items: center; gap: 7px; color: var(--theme-ink); font-size: 12px; font-weight: 700;
  select { max-width: 175px; min-height: 36px; border: 1px solid #ffffff; border-radius: 10px; padding: 6px 8px; background: #fffffff0; color: var(--theme-ink); font: inherit; cursor: pointer; }
  select:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
  @media (max-width: 760px) { span { display: none; } select { max-width: 145px; } }
`;
const WelcomeHeader = styled.header`
  position: absolute; z-index: 5; top: 0; right: 0; left: 0; display: flex; align-items: center; justify-content: flex-end; gap: 16px; padding: 22px 30px; color: #283d59; font-size: 13px;
  button { display: inline-flex; align-items: center; gap: 10px; }
  button { flex-shrink: 0; min-height: 40px; padding: 0 13px; border: 1px solid #d9e5f3; border-radius: 11px; color: #435d7e; background: rgba(255,255,255,.82); font-weight: 600; white-space: nowrap; cursor: pointer; }
  button:hover:not(:disabled) { background: white; border-color: #aac9f1; }
  button:focus-visible { outline: 2px solid #146ff5; outline-offset: 3px; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  @media (max-width: 760px) { padding: max(14px, env(safe-area-inset-top)) 16px 14px; }
`;
const MobileTabs = styled.nav`
  display: none;
  @media (max-width: 760px) {
    position: absolute; z-index: 30; top: 0; right: 0; left: 0; display: flex; align-items: center; justify-content: center; gap: 4px; height: 56px; padding: 6px 12px; border-bottom: 1px solid #e6ecf4; background: white;
    button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-width: 116px; min-height: 42px; border: 0; border-radius: 10px; color: #5e7088; background: transparent; font-size: 13px; font-weight: 700; cursor: pointer; }
    button[aria-pressed='true'] { color: #145bcc; background: #eaf3ff; }
    button:focus-visible { outline: 2px solid #146ff5; outline-offset: -2px; }
    i { width: 6px; height: 6px; border-radius: 50%; background: #1768e8; }
  }
`;
const Sidebar = styled.div<{ $welcome: boolean; $animate: boolean; $mobileView: 'chat' | 'route' }>`
  position: relative; z-index: 3; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: ${({ $welcome }) => $welcome ? 'transparent' : '#fff'};
  border-right: ${({ $welcome }) => $welcome ? '1px solid transparent' : '1px solid #e5e9ef'};
  transform: ${({ $welcome }) => $welcome ? 'translateX(calc(50vw - 50%))' : 'translateX(0)'};
  transition: ${({ $animate }) => $animate ? 'transform 500ms cubic-bezier(.22, 1, .36, 1)' : 'none'};
  @media (prefers-reduced-motion: reduce) { transition: none; }
  @media (max-width: 760px) {
    position: absolute; inset: ${({ $welcome }) => $welcome ? '0' : '56px 0 0'}; display: ${({ $welcome, $mobileView }) => !$welcome && $mobileView === 'route' ? 'none' : 'flex'}; border: 0; transform: none;
  }
`;
const ChatResizeHandle = styled.div`
  position: absolute; z-index: 9; right: -10px; top: 50%; width: 20px; height: 72px; display: grid; place-items: center; transform: translateY(-50%); border-radius: 10px; cursor: col-resize; touch-action: none;
  &::after { content: ''; width: 4px; height: 28px; border-radius: 4px; background: #b6c8df; transition: background 160ms; }
  &:hover::after, &:focus-visible::after { background: #146ff5; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  @media (max-width: 760px) { display: none; }
`;
const ChatHistory = styled.div<{ $welcome: boolean }>`
  display: ${({ $welcome }) => $welcome ? 'none' : 'grid'}; gap: 8px; padding: 14px 14px 0;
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
  display: flex; align-items: center; gap: 12px; min-width: 0; width: 100%; padding: 12px; border: 1px solid ${({ $active }) => $active ? '#cce0ff' : 'transparent'}; border-radius: 12px; background: ${({ $active }) => $active ? '#f2f7ff' : '#fff'}; text-align: left; cursor: pointer;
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
const Workspace = styled.section<{ $welcome: boolean; $mobileView: 'chat' | 'route' }>`
  position: relative;
  display: grid;
  grid-template-rows: 72px minmax(0, 1fr);
  min-width: 0;
  padding-bottom: 0;
  overflow: hidden;
  visibility: ${({ $welcome }) => $welcome ? 'hidden' : 'visible'};
  opacity: ${({ $welcome }) => $welcome ? 0 : 1};
  transition: opacity 350ms cubic-bezier(.22, 1, .36, 1);
  @media (prefers-reduced-motion: reduce) { transition: none; }
  @media (max-width: 760px) { position: absolute; inset: 56px 0 0; display: ${({ $welcome, $mobileView }) => !$welcome && $mobileView === 'route' ? 'grid' : 'none'}; }
`;
const WorkStatus = styled.div<{ $hasGraph: boolean }>`
  position: absolute; z-index: 25; top: ${props => props.$hasGraph ? '90px' : '50%'}; left: 50%; display: grid; justify-items: center; gap: 8px; padding: 13px 20px; border: 1px solid #d5e5fb; border-radius: 14px; background: #ffffffed; color: #245caa; box-shadow: 0 8px 26px #24384d16; font-size: 12px; font-weight: 700; transform: translate(-50%, ${props => props.$hasGraph ? '0' : '-50%'}); white-space: nowrap; pointer-events: none;
  .flight { position: relative; display: block; width: 120px; height: 26px; overflow: hidden; }
  .flight i { position: absolute; top: 13px; left: 8px; right: 8px; border-top: 1px dashed #9dc0ee; }
  .flight svg { position: absolute; top: 3px; left: 0; color: #146ff5; animation: plane-flight 2.6s cubic-bezier(.42, 0, .58, 1) infinite; }
  @keyframes plane-flight { 0% { opacity: 0; transform: translateX(-4px) rotate(45deg); } 12% { opacity: 1; } 88% { opacity: 1; } 100% { opacity: 0; transform: translateX(104px) rotate(45deg); } }
  @media (prefers-reduced-motion: reduce) { .flight svg { left: 50px; animation: none; transform: rotate(45deg); } }
`;
const PreviewBanner = styled.aside`
  position: absolute; z-index: 20; top: 82px; right: 12px; left: 12px; display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 13px; border: 1px solid #cfe0f8; border-radius: 12px; color: #355a89; background: #fff; box-shadow: 0 8px 24px #24384d1f; font-size: 11px; font-weight: 650;
  span { flex: 1; }
  button { min-height: 34px; padding: 6px 9px; border: 0; border-radius: 8px; color: #145bcc; background: #edf5ff; font: inherit; cursor: pointer; }
  .dismiss { display: grid; place-items: center; width: 34px; padding: 0; color: #647a95; background: #f3f6fa; }
  button:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;
const CityActionPopup = styled(Popover.Content)`
  z-index: 90; width: min(290px, calc(100vw - 32px)); padding: 16px; border: 1px solid #d5e4f7; border-radius: 14px; background: #fff; box-shadow: 0 14px 36px #263e6029;
  form { display: grid; gap: 9px; }
  strong { color: #233750; font-size: 13px; }
  span { color: #718198; font-size: 12px; }
  textarea { width: 100%; padding: 9px 10px; resize: vertical; border: 1px solid #d7e2ef; border-radius: 9px; color: #263b58; background: #fff; font: inherit; font-size: 13px; }
  textarea::placeholder { color: #8a9ab0; }
  button { min-height: 36px; border: 0; border-radius: 9px; color: #fff; background: #146ff5; font-size: 12px; font-weight: 700; cursor: pointer; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  textarea:focus-visible, button:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;
const Topbar = styled.header`
  .topbar-actions { display: flex; align-items: center; gap: 8px; }
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 26px;
  border-bottom: 1px solid #e8ecf1;
  background: rgba(255,255,255,.94);
  @media (max-width: 760px) { padding: 0 16px; }
`;
const TitleBlock = styled.div`
  min-width: 0;

  h1, span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h1 { margin: 0; font-size: 18px; letter-spacing: -0.02em; }
  span { display: block; margin-top: 4px; color: #8590a1; font-size: 11px; }
`;
const RouteChoices = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  label { display: grid; gap: 4px; min-width: 0; color: #27354a; }
  select { max-width: 100%; padding: 6px; border: 1px solid #c5ccd6; border-radius: 6px; background: white; color: inherit; font: inherit; }
`;
const TripBar = styled.footer<{ $inspectorWidth: number }>`
  position: absolute; z-index: 20; bottom: 16px; left: 12px; right: ${props => props.$inspectorWidth ? props.$inspectorWidth + 36 : 12}px; width: max-content; max-width: calc(100% - ${props => props.$inspectorWidth ? props.$inspectorWidth + 48 : 24}px); margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; padding: 7px 8px 7px 15px; border: 1px solid #e2e7ed; border-radius: 13px; color: #647186; background: rgba(255,255,255,.96); box-shadow: 0 10px 26px rgba(45, 62, 87, .13); font-size: 11px;
  i { width: 3px; height: 3px; border-radius: 50%; background: #c5ccd6; } b { color: #27354a; white-space: nowrap; }
  button { border: 0; border-radius: 8px; padding: 9px 12px; background: linear-gradient(120deg, var(--theme-accent), var(--theme-accent-end)); color: white; font: inherit; cursor: pointer; white-space: nowrap; }
  .date-needed { position: relative; font-weight: 700; box-shadow: 0 0 0 2px #146ff538; }
  .date-needed::after { content: ''; position: absolute; inset: -4px; border: 2px solid #146ff5; border-radius: 11px; opacity: .45; pointer-events: none; }
  @media (prefers-reduced-motion: no-preference) {
    .date-needed::after { animation: date-pulse 1.8s cubic-bezier(.4, 0, .2, 1) infinite; }
    @keyframes date-pulse { 0%, 100% { opacity: .35; transform: scale(1); } 50% { opacity: .85; transform: scale(1.07); } }
  }
  @media (max-width: 760px) { right: 12px; bottom: max(12px, env(safe-area-inset-bottom)); width: calc(100% - 24px); max-width: none; max-height: 35%; overflow-y: auto; z-index: ${props => props.$inspectorWidth ? 10 : 20}; }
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
