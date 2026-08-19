import { Check, ChevronRight, Plane, Star, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import styled from 'styled-components';

import type { RouteScenarioId, TravelNodeData, TravelSelections } from '@/domain/travel-graph/types';
import { fares, formatPrice, hotelRates, hotels, routeScenarios, transportOffers } from '@/features/travel-planner/mocks/travelPlannerFixtures';

type InspectorDrawerProps = {
  hotelBudgetMax?: number;
  node?: TravelNodeData;
  onAddHotel: (hotelId: string, rateId: string) => void;
  onAddRoute: (routeId: RouteScenarioId) => void;
  onAddTransport: (offerId: string, fareId: string) => void;
  onClose: () => void;
  onRemoveHotel: () => void;
  onRemoveRoute: () => void;
  onRemoveTransport: () => void;
  selections: TravelSelections;
};

export function InspectorDrawer({ hotelBudgetMax, node, selections, onAddHotel, onAddRoute, onAddTransport, onClose, onRemoveHotel, onRemoveRoute, onRemoveTransport }: InspectorDrawerProps) {
  const isHotel = node?.kind === 'hotel';
  const isTransport = node?.kind === 'airport' || node?.kind === 'origin' || node?.kind === 'return';
  const transportDestination = transportOffers.find(offer => offer.id === selections.transportOfferId)?.destination;

  return (
    <Drawer $open={Boolean(node)}>
      <DrawerHeader>
        <div><Eyebrow>{isHotel ? 'Проживание' : isTransport ? 'Транспорт' : 'Маршрут'}</Eyebrow><h2>{node?.title ?? 'Детали'}</h2></div>
        <CloseButton aria-label="Закрыть" onClick={onClose}><X size={17} /></CloseButton>
      </DrawerHeader>
      {isHotel ? <HotelPanel budgetMax={hotelBudgetMax} onAddHotel={onAddHotel} onRemoveHotel={onRemoveHotel} selectedRoute={selections.routeId} selections={selections} /> : isTransport ? <TransportPanel onAddTransport={onAddTransport} onRemoveTransport={onRemoveTransport} selectedRoute={selections.routeId} selections={selections} /> : <RoutePanel onAddRoute={onAddRoute} onRemoveRoute={onRemoveRoute} selectedRouteId={selections.routeId} transportDestination={transportDestination} />}
    </Drawer>
  );
}

function RoutePanel({ onAddRoute, onRemoveRoute, selectedRouteId, transportDestination }: { onAddRoute: (routeId: RouteScenarioId) => void; onRemoveRoute: () => void; selectedRouteId?: RouteScenarioId; transportDestination?: 'bangkok' | 'phuket' }) {
  const [draftRouteId, setDraftRouteId] = useState<RouteScenarioId>(selectedRouteId ?? 'bangkok-phuket');
  const selectedRoute = routeScenarios.find(route => route.id === selectedRouteId);
  const draftRoute = routeScenarios.find(route => route.id === draftRouteId) ?? routeScenarios[0];
  const isCommitted = selectedRouteId === draftRouteId;
  const visibleRoutes = transportDestination === 'bangkok'
    ? routeScenarios.filter(route => route.id === 'bangkok-phuket')
    : transportDestination === 'phuket'
      ? routeScenarios.filter(route => route.id === 'phuket-only')
      : routeScenarios;

  useEffect(() => {
    if (selectedRouteId) setDraftRouteId(selectedRouteId);
  }, [selectedRouteId]);

  useEffect(() => {
    if (transportDestination === 'bangkok') setDraftRouteId('bangkok-phuket');
    if (transportDestination === 'phuket') setDraftRouteId('phuket-only');
  }, [transportDestination]);

  return <>
    {selectedRoute ? <RouteSummary><RouteTop><span>{selectedRoute.label}</span><Status><Check size={12} /> В маршруте</Status></RouteTop><p>{selectedRoute.days} · 1 человек · {selectedRoute.id === 'bangkok-phuket' ? '1 пересадка' : 'больше моря'}</p><RoutePrice>от {formatPrice(selectedRoute.priceFrom)} <small>на человека</small></RoutePrice></RouteSummary> : <DrawerLead>Выберите, как продолжить путешествие. Можно начать с перелёта и вернуться сюда позже.</DrawerLead>}
    <Section><SectionTitle>{transportDestination ? 'Совместимое продолжение' : 'Куда дальше'}</SectionTitle>{visibleRoutes.map(route => <RouteChoice $active={route.id === draftRouteId} key={route.id} onClick={() => setDraftRouteId(route.id)}><RouteArt $variant={route.id} /><div><b>{route.label}</b><span>{route.description}</span><em>{route.days} · от {formatPrice(route.priceFrom)}</em></div>{route.id === selectedRouteId ? <SelectedMark><Check size={13} /></SelectedMark> : <ChevronRight size={16} />}</RouteChoice>)}</Section>
    {isCommitted ? <RemoveButton onClick={onRemoveRoute}><Trash2 size={15} /> Убрать из маршрута</RemoveButton> : <PrimaryButton onClick={() => onAddRoute(draftRoute.id)}>{selectedRouteId ? 'Изменить продолжение' : 'Добавить в маршрут'} <Check size={16} /></PrimaryButton>}
  </>;
}

function TransportPanel({ onAddTransport, onRemoveTransport, selectedRoute, selections }: { onAddTransport: (offerId: string, fareId: string) => void; onRemoveTransport: () => void; selectedRoute?: RouteScenarioId; selections: TravelSelections }) {
  const [draftOfferId, setDraftOfferId] = useState<string | undefined>(selections.transportOfferId);
  const [draftFareId, setDraftFareId] = useState<string | undefined>(selections.fareId);

  useEffect(() => {
    setDraftOfferId(selections.transportOfferId);
    setDraftFareId(selections.fareId);
  }, [selectedRoute]);

  const destination = selectedRoute === 'bangkok-phuket' ? 'bangkok' : selectedRoute === 'phuket-only' ? 'phuket' : undefined;
  const visibleOffers = destination ? transportOffers.filter(offer => offer.destination === destination) : transportOffers;
  const currentOffer = visibleOffers.find(offer => offer.id === draftOfferId);
  const visibleFares = currentOffer ? fares.filter(fare => currentOffer.fareIds.includes(fare.id)) : [];
  const isCommitted = selections.transportOfferId === draftOfferId && selections.fareId === draftFareId && Boolean(draftFareId);

  return <>
    <DrawerLead>{selectedRoute ? `Показаны рейсы, которые подходят к выбранному продолжению: «${selectedRoute === 'bangkok-phuket' ? 'Бангкок + Пхукет' : 'Только Пхукет'}».` : 'Начните с рейса: после добавления граф подсветит город прилёта и доступные продолжения.'}</DrawerLead>
    <Section><SectionTitle>Рейсы</SectionTitle>{visibleOffers.map(offer => <OfferChoice $active={draftOfferId === offer.id} key={offer.id} onClick={() => { setDraftOfferId(offer.id); setDraftFareId(undefined); }}><Plane size={16} /><div><b>{offer.carrier}</b><span>{offer.departure} · {offer.duration}</span><em>{offer.transfer}</em></div><strong>от {formatPrice(offer.price)}</strong></OfferChoice>)}</Section>
    {currentOffer && <Section><SectionTitle>Тарифы · {currentOffer.carrier}</SectionTitle>{visibleFares.map(fare => <FareChoice $active={draftFareId === fare.id} key={fare.id} onClick={() => setDraftFareId(fare.id)}><div><b>{fare.name}</b><span>{fare.baggage} · {fare.refundable ? 'возвратный' : 'невозвратный'}</span></div><strong>{formatPrice(fare.price)}</strong>{selections.fareId === fare.id && selections.transportOfferId === currentOffer.id && <SelectedMark><Check size={13} /></SelectedMark>}</FareChoice>)}</Section>}
    {isCommitted ? <RemoveButton onClick={onRemoveTransport}><Trash2 size={15} /> Убрать из маршрута</RemoveButton> : <PrimaryButton disabled={!draftOfferId || !draftFareId} onClick={() => draftOfferId && draftFareId && onAddTransport(draftOfferId, draftFareId)}>Добавить в маршрут <Check size={16} /></PrimaryButton>}
  </>;
}

function HotelPanel({ budgetMax, onAddHotel, onRemoveHotel, selectedRoute, selections }: { budgetMax?: number; onAddHotel: (hotelId: string, rateId: string) => void; onRemoveHotel: () => void; selectedRoute?: RouteScenarioId; selections: TravelSelections }) {
  const [draftHotelId, setDraftHotelId] = useState<string | undefined>(selections.hotelId);
  const [draftRateId, setDraftRateId] = useState<string | undefined>(selections.rateId);
  const selectedHotel = hotels.find(hotel => hotel.id === draftHotelId);
  const visibleRates = selectedHotel ? hotelRates.filter(rate => selectedHotel.rateIds.includes(rate.id)) : [];
  const visibleHotels = budgetMax ? hotels.filter(hotel => hotel.pricePerNight <= budgetMax) : hotels;
  const isCommitted = selections.hotelId === draftHotelId && selections.rateId === draftRateId && Boolean(draftRateId);

  useEffect(() => {
    setDraftHotelId(selections.hotelId);
    setDraftRateId(selections.rateId);
  }, [selectedRoute]);

  if (!selectedRoute) return <Prerequisite>Сначала добавьте город или продолжение поездки. После этого можно выбрать проживание в нём.</Prerequisite>;

  return <>
    <DrawerLead>Цены показаны за ночь. Выбор номера не меняет транспортную часть маршрута.</DrawerLead>
    <Section><SectionTitle>Подходящие отели</SectionTitle>{budgetMax && <BudgetNote>До {formatPrice(budgetMax)} / ночь · {visibleHotels.length} варианта</BudgetNote>}{visibleHotels.map(hotel => <HotelChoice $active={draftHotelId === hotel.id} key={hotel.id} onClick={() => { setDraftHotelId(hotel.id); setDraftRateId(undefined); }}><HotelArt /><div><b>{hotel.name} <Star size={11} fill="#ffb020" /></b><span>{hotel.location}</span><em>{hotel.rating} · от {formatPrice(hotel.pricePerNight)} / ночь</em></div>{selections.hotelId === hotel.id && selections.rateId && <SelectedMark><Check size={13} /></SelectedMark>}</HotelChoice>)}</Section>
    {selectedHotel && <Section><SectionTitle>Номер и условия</SectionTitle>{visibleRates.map(rate => <FareChoice $active={draftRateId === rate.id} key={rate.id} onClick={() => setDraftRateId(rate.id)}><div><b>{rate.label}</b><span>{rate.freeCancellation ? 'Бесплатная отмена' : 'Невозвратный'} · {rate.breakfastIncluded ? 'завтрак включён' : 'без завтрака'}</span></div><strong>{formatPrice(rate.price)} / ночь</strong>{selections.rateId === rate.id && selections.hotelId === selectedHotel.id && <SelectedMark><Check size={13} /></SelectedMark>}</FareChoice>)}</Section>}
    {isCommitted ? <RemoveButton onClick={onRemoveHotel}><Trash2 size={15} /> Убрать из маршрута</RemoveButton> : <PrimaryButton disabled={!draftHotelId || !draftRateId} onClick={() => draftHotelId && draftRateId && onAddHotel(draftHotelId, draftRateId)}>Добавить в маршрут <Check size={16} /></PrimaryButton>}
  </>;
}

const Drawer = styled.aside<{ $open: boolean }>`
  position: absolute; z-index: 15; top: 12px; right: 12px; bottom: 12px; display: flex; flex-direction: column; width: 336px; padding: 18px; overflow-y: auto; border: 1px solid #e1e7ee; border-radius: 18px; background: rgba(255,255,255,.97); box-shadow: 0 18px 50px rgba(33,48,74,.16); backdrop-filter: blur(18px); opacity: ${props => props.$open ? 1 : 0}; transform: translateX(${props => props.$open ? '0' : '24px'}); pointer-events: ${props => props.$open ? 'auto' : 'none'}; transition: 180ms ease;
`;
const DrawerHeader = styled.div`display: flex; align-items: flex-start; justify-content: space-between; h2 { margin: 2px 0 0; color: #202838; font-size: 17px; letter-spacing: -.02em; }`;
const Eyebrow = styled.p`margin: 0; color: #8d98a8; font-size: 10px; font-weight: 700; text-transform: uppercase;`;
const CloseButton = styled.button`display: grid; width: 28px; height: 28px; place-items: center; border: 0; border-radius: 8px; color: #718097; background: #f5f7fa; cursor: pointer;`;
const DrawerLead = styled.p`margin: 16px 0 0; color: #758195; font-size: 11px; line-height: 1.45;`;
const RouteSummary = styled.section`margin-top: 18px; padding: 13px; border: 1px solid #cfe4ff; border-radius: 13px; background: #f8fbff; p { margin: 7px 0; color: #78869a; font-size: 11px; }`;
const RouteTop = styled.div`display: flex; align-items: center; justify-content: space-between; gap: 6px; color: #24334b; font-size: 12px; font-weight: 760;`;
const Status = styled.span`display: inline-flex; align-items: center; gap: 3px; padding: 4px 5px; border-radius: 6px; color: #078456; background: #e7f8ef; font-size: 9px; white-space: nowrap;`;
const RoutePrice = styled.strong`color: #146ff5; font-size: 16px; small { color: #9ba4b2; font-size: 10px; font-weight: 500; }`;
const Section = styled.section`margin-top: 18px;`;
const SectionTitle = styled.h3`margin: 0 0 9px; color: #334055; font-size: 12px;`;
const BudgetNote = styled.p`margin: -3px 0 8px; color: #146ff5; font-size: 10px; font-weight: 700;`;
const choiceStyles = (active: boolean) => `--choice-border:${active ? '#a7d1ff' : '#e5e9ef'};--choice-bg:${active ? '#f5faff' : '#fff'};`;
const Choice = styled.button<{ $active: boolean }>`
  ${props => choiceStyles(props.$active)} display: flex; width: 100%; align-items: center; gap: 9px; margin-top: 7px; padding: 8px; border: 1px solid var(--choice-border); border-radius: 11px; color: #253248; background: var(--choice-bg); text-align: left; cursor: pointer; transition: 140ms ease; &:hover { border-color: #a7d1ff; } div { display: grid; flex: 1; min-width: 0; gap: 3px; } b { display: flex; align-items: center; gap: 3px; font-size: 11px; } span, em { overflow: hidden; color: #8b96a7; font-size: 10px; font-style: normal; text-overflow: ellipsis; white-space: nowrap; } > svg { flex: 0 0 auto; color: #9aa5b5; }
`;
const RouteChoice = styled(Choice)``;
const OfferChoice = styled(Choice)`strong { color: #146ff5; font-size: 11px; white-space: nowrap; }`;
const FareChoice = styled(Choice)`strong { color: #27354a; font-size: 11px; white-space: nowrap; }`;
const HotelChoice = styled(Choice)``;
const SelectedMark = styled.span`display: grid; flex: 0 0 auto; width: 20px; height: 20px; place-items: center; border-radius: 50%; color: #fff; background: #0eaf74;`;
const RouteArt = styled.span<{ $variant: RouteScenarioId }>`flex: 0 0 auto; width: 36px; height: 42px; border-radius: 8px; background: ${props => props.$variant === 'bangkok-phuket' ? 'linear-gradient(150deg,#e8c495,#315173)' : 'linear-gradient(150deg,#98d9d8,#f1d49e 50%,#2485a4)'};`;
const HotelArt = styled.span`flex: 0 0 auto; width: 36px; height: 38px; border-radius: 8px; background: linear-gradient(150deg,#d8b58b,#f2e7d6 45%,#7e9fb0);`;
const PrimaryButton = styled.button`display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; margin-top: auto; padding: 12px; border: 0; border-radius: 11px; color: #fff; background: linear-gradient(90deg,#ff6633,#ff8e2c); box-shadow: 0 8px 18px rgba(246,99,43,.24); font: 750 12px inherit; cursor: pointer; &:disabled { cursor: default; opacity: .55; box-shadow: none; }`;
const RemoveButton = styled.button`display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; margin-top: auto; padding: 11px; border: 1px solid #f1c6c1; border-radius: 11px; color: #c6483e; background: #fff8f7; font: 750 12px inherit; cursor: pointer; &:hover { border-color: #e99e95; background: #fff3f1; }`;
const Prerequisite = styled.p`margin: 18px 0 0; padding: 13px; border: 1px dashed #d9e0ea; border-radius: 12px; color: #78869a; background: #fafbfd; font-size: 11px; line-height: 1.45;`;
