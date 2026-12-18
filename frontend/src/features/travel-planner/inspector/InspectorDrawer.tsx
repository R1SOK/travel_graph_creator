import { TravelIcon } from '../vibe/TravelIcon';
import { ArrowRight, BedDouble, Building2, Check, ExternalLink, Map, MapPin, Plane, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import styled from 'styled-components';

import { tutuUrl } from '@/domain/travel-graph/checkout';
import { formatAirportTime, formatMinutes } from '@/domain/travel-graph/flightConnections';

import { DecisionActions } from '@/features/travel-planner/graph/DecisionActions';
import type { TransportChoice, TransportDecision } from '@/domain/travel-graph/transportDecisions';
import type { HotelChoice } from '@/domain/travel-graph/hotelDecisions';
import type { BackendHotelNode } from '@/domain/travel-graph/backendGraph';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

type InspectorDrawerProps = {
  node?: TravelNodeData;
  transport?: TransportEdgeData;
  onClose: () => void;
  onDecision?: (choice: TransportChoice, decision: TransportDecision) => void;
  onHotelDecision?: (choice: HotelChoice, selected: boolean) => void;
  onHighlightChange?: (choice?: TransportChoice) => void;
  onWidthChange?: (width: number) => void;
  onShowOnGraph?: (choice: TransportChoice) => void;
  hotels?: BackendHotelNode[];
  selectedHotelId?: string;
  hotelHasMore?: boolean;
  hotelSearching?: boolean;
  onHotelSearch?: (cityId: string) => void;
  onLoadMoreHotels?: (cityId: string) => void;
};

const kindLabels: Record<TravelNodeData['kind'], string> = {
  origin: 'Начало маршрута',
  city: 'Город',
  airport: 'Аэропорт',
  hotel: 'Проживание',
  activity: 'Активность',
  return: 'Возвращение',
};

const statusLabels: Record<TravelNodeData['status'], string> = {
  selected: 'Выбрано',
  candidate: 'В маршруте',
  alternative: 'Альтернатива',
  unavailable: 'Недоступно',
  rejected: 'Отклонено',
};

const icons = {
  origin: MapPin,
  city: Building2,
  airport: Plane,
  hotel: BedDouble,
  activity: TravelIcon,
  return: Plane,
};

const offerStatusLabels: Record<TravelNodeData['status'], string> = {
  selected: 'Подтверждён', candidate: 'Не выбран', alternative: 'Альтернатива', unavailable: 'Недоступен', rejected: 'Отклонён',
};

function displayTime(value?: string) {
  const formatted = formatAirportTime(value);
  const parts = formatted.match(/^(\d{2}\.\d{2})\s+(\d{2}:\d{2})$/);
  return parts ? { date: parts[1], time: parts[2] } : { date: '', time: formatted };
}

export function InspectorDrawer({ node, transport, onClose, onDecision, onHotelDecision, onHighlightChange, onWidthChange, onShowOnGraph, hotels = [], selectedHotelId, hotelHasMore = false, hotelSearching = false, onHotelSearch, onLoadMoreHotels }: InspectorDrawerProps) {
  const Icon = node ? icons[node.kind] : MapPin;
  const open = Boolean(node || transport);
  const drawerRef = useRef<HTMLElement>(null);
  const offerListRef = useRef<HTMLDivElement>(null);
  const offerScroll = useRef<{ key: string; top: number }>({ key: '', top: 0 });
  const resizeStart = useRef<{ x: number; width: number }>();
  const [preferredWidth, setPreferredWidth] = useState(360);
  const [maxWidth, setMaxWidth] = useState(720);
  const minWidth = Math.min(300, maxWidth);
  const width = Math.max(minWidth, Math.min(preferredWidth, maxWidth));
  const offerListKey = transport ? `${transport.choice?.stageId ?? ''}:${transport.choice?.edgeId ?? transport.label}` : '';

  useLayoutEffect(() => {
    const parent = drawerRef.current?.parentElement;
    if (!parent) return;
    const measure = () => setMaxWidth(Math.max(200, Math.min(720, parent.clientWidth - (parent.clientWidth > 560 ? 180 : 24))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => { onWidthChange?.(open ? width : 0); }, [onWidthChange, open, width]);

  useLayoutEffect(() => {
    const list = offerListRef.current;
    if (!list || !offerListKey) return;
    if (offerScroll.current.key !== offerListKey) offerScroll.current = { key: offerListKey, top: 0 };
    list.scrollTop = offerScroll.current.top;
  }, [offerListKey]);

  const resize = (next: number) => setPreferredWidth(Math.max(minWidth, Math.min(maxWidth, next)));
  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    resizeStart.current = { x: event.clientX, width };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: PointerEvent<HTMLDivElement>) => {
    if (resizeStart.current) resize(resizeStart.current.width + resizeStart.current.x - event.clientX);
  };
  const resizeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === 'ArrowLeft') resize(width + step);
    else if (event.key === 'ArrowRight') resize(width - step);
    else if (event.key === 'Home') resize(minWidth);
    else if (event.key === 'End') resize(maxWidth);
    else return;
    event.preventDefault();
  };

  return (
    <Drawer ref={drawerRef} id="trip-inspector" $open={open} $width={width} aria-hidden={!open}>
      {open && <ResizeHandle role="separator" tabIndex={0} aria-label="Изменить ширину панели" aria-controls="trip-inspector" aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={Math.round(width)} title="Потяните или используйте стрелки для изменения ширины" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={() => { resizeStart.current = undefined; }} onPointerCancel={() => { resizeStart.current = undefined; }} onLostPointerCapture={() => { resizeStart.current = undefined; }} onKeyDown={resizeKey} />}
      {node && <>
        <DrawerHeader>
          <div><Eyebrow>{kindLabels[node.kind]}</Eyebrow><h2>{node.title}</h2></div>
          <IconButton aria-label="Закрыть" onClick={onClose}><X size={17} /></IconButton>
        </DrawerHeader>
        <Summary>
          <IconBadge><Icon size={18} /></IconBadge>
          <div>
            {node.subtitle && <Subtitle>{node.subtitle}</Subtitle>}
            <Status><Check size={12} /> {node.hotelChoice ? (node.status === 'selected' ? 'Подтверждён' : 'Не подтверждён') : statusLabels[node.status]}</Status>
          </div>
        </Summary>
        <Details>
          <h3>Детали</h3>
          {node.detail && <DetailRow><span>Описание</span><strong>{node.detail}</strong></DetailRow>}
          {node.duration && <DetailRow><span>Время</span><strong>{node.duration}</strong></DetailRow>}
          {node.price && <DetailRow><span>Стоимость</span><strong>{node.price}</strong></DetailRow>}
          {!node.detail && !node.duration && !node.price && <EmptyDetails>Дополнительные данные для этой точки пока не загружены.</EmptyDetails>}
        </Details>
        {(node.kind === 'city' || node.kind === 'origin') && node.nodeId && <HotelSection>
          <div className="hotel-heading"><div><h3>Проживание</h3><span>{hotels.length ? `Вариантов: ${hotels.length}` : 'Выберите жильё для этого города'}</span></div></div>
          {!hotels.length && <HotelSearchButton type="button" disabled={hotelSearching} onClick={() => onHotelSearch?.(node.nodeId!)}>{hotelSearching ? 'Ищем жильё…' : 'Подобрать проживание'}</HotelSearchButton>}
          {hotels.map(hotel => {
            const price = hotel.summary.bestOffer?.price ?? hotel.summary.bestOffer?.total;
            const selected = hotel.id === selectedHotelId;
            const hotelUrl = tutuUrl(hotel.booking?.primaryUrl) || tutuUrl(hotel.booking?.fallbackUrl);
            return <HotelOffer key={hotel.id}>
              {hotel.photos?.[0] && <img src={hotel.photos[0]} alt="" loading="lazy" />}
              <div><strong>{hotel.name}</strong><p>{[hotel.stars ? `${hotel.stars} ★` : '', hotel.rating?.value ? `Рейтинг ${hotel.rating.value}` : '', hotel.address].filter(Boolean).join(' · ')}</p>
                {price && price.amount > 0 && <b>{new Intl.NumberFormat('ru-RU').format(price.amount)} {price.currency === 'RUB' ? '₽' : price.currency} <small>за {hotel.stay.nights} ноч.</small></b>}
                <div className="hotel-actions"><button type="button" aria-pressed={selected} disabled={hotelSearching} onClick={() => onHotelDecision?.({ cityNodeId: node.nodeId!, hotelNodeId: hotel.id }, !selected)}>{selected ? 'Подтверждён' : 'Подтвердить'}</button>{hotelUrl && <a href={hotelUrl} target="_blank" rel="noopener noreferrer">На Tutu ↗</a>}</div>
              </div>
            </HotelOffer>;
          })}
          {hotelHasMore && <HotelSearchButton type="button" disabled={hotelSearching} onClick={() => onLoadMoreHotels?.(node.nodeId!)}>{hotelSearching ? 'Загружаем…' : 'Показать ещё варианты'}</HotelSearchButton>}
        </HotelSection>}
        {node.hotelChoice && onHotelDecision && <HotelDecision type="button" aria-pressed={node.status === 'selected'} onClick={() => onHotelDecision(node.hotelChoice!, node.status !== 'selected')}>
          {node.status === 'selected' ? 'Отменить подтверждение' : 'Подтвердить отель'}
        </HotelDecision>}
        {node.hotelChoice && <EmptyDetails>Выбор сохраняется в маршруте и не является бронированием.</EmptyDetails>}
        {node.bookingUrl && <TutuLink href={node.bookingUrl} rel="noreferrer" target="_blank">Открыть на Tutu <ExternalLink size={14} /></TutuLink>}
      </>}
      {transport && <>
        <DrawerHeader>
          <div><Eyebrow>Билеты Tutu</Eyebrow><h2>{transport.label}</h2></div>
          <IconButton aria-label="Закрыть" onClick={onClose}><X size={17} /></IconButton>
        </DrawerHeader>
        <TransportLead>{transport.options?.some(option => option.synthetic)
          ? 'Туту не нашёл билетов. Демо-варианты показывают примерное время и стоимость для планирования.'
          : 'Конкретные предложения на выбранную дату. Цена и наличие могут измениться на странице оформления.'}</TransportLead>
        <OfferList ref={offerListRef} onScroll={event => { offerScroll.current = { key: offerListKey, top: event.currentTarget.scrollTop }; }}>
          {transport.options?.slice().sort((left, right) => Number(right.choice?.optionId === transport.choice?.optionId) - Number(left.choice?.optionId === transport.choice?.optionId)).map(option => {
            const departure = displayTime(option.departureAt);
            const arrival = displayTime(option.arrivalAt);
            return <OfferCard key={option.id} tabIndex={option.choice ? 0 : undefined} onMouseEnter={() => onHighlightChange?.(option.choice)} onMouseLeave={() => onHighlightChange?.()} onFocus={() => onHighlightChange?.(option.choice)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onHighlightChange?.(); }}>
            <OfferTop><div><OfferCarrier>{option.label}</OfferCarrier><OfferStatus $status={option.status ?? 'candidate'}>{offerStatusLabels[option.status ?? 'candidate']}</OfferStatus></div><OfferPrice><strong>{option.price || 'Цена уточняется'}</strong><span>{option.synthetic ? 'ориентир за всех' : 'по данным поиска'}</span></OfferPrice></OfferTop>
            <OfferSchedule>
              <div><small>Отправление</small><strong>{departure.time}</strong>{departure.date && <span>{departure.date}</span>}</div>
              <JourneyLength><span>{option.duration || 'В пути'}</span><div><i /><ArrowRight size={14} aria-hidden="true" /></div></JourneyLength>
              <div className="arrival"><small>Прибытие</small><strong>{arrival.time}</strong>{arrival.date && <span>{arrival.date}</span>}</div>
            </OfferSchedule>
            {(option.from || option.to) && <OfferLocations><p><MapPin size={14} aria-hidden="true" /><span>{option.from || transport.from || 'Пункт отправления'}</span></p><p><MapPin size={14} aria-hidden="true" /><span>{option.to || transport.to || 'Пункт прибытия'}</span></p></OfferLocations>}
            <OfferMeta>{[option.connectionSummary, option.connectionSummary ? 'время местное' : ''].filter(Boolean).join(' · ')}{option.connectionSummary && ' · '}{option.displayedOnGraph ? 'на схеме' : <><span className="mouse-hint">появится на схеме при наведении</span><span className="touch-hint">можно показать на схеме</span></>}</OfferMeta>
            {option.connections?.map((connection, index) => <ConnectionNote key={index}>
              Пересадка: {connection.arrivalAirport}{connection.waitMinutes !== undefined ? ` · ${formatMinutes(connection.waitMinutes)}` : ' · Время не указано'}
              {connection.airportChanged && <p>Смена аэропорта: следующий вылет из {connection.departureAirport}</p>}
            </ConnectionNote>)}
            {option.segments && option.segments.length > 1 && <FlightDetails><summary>Детали перелётов</summary><FlightTimeline aria-label="Сегменты перелёта">
              {option.segments.map((segment, index) => <li key={index}>
                <strong>{segment.from.label} → {segment.to.label}</strong>
                <p>{[segment.carrier, segment.number].filter(Boolean).join(' · ')}</p>
                <p>{formatAirportTime(segment.departureAt)} → {formatAirportTime(segment.arrivalAt)}{segment.durationMin !== undefined ? ` · ${formatMinutes(segment.durationMin)}` : ''}</p>
              </li>)}
            </FlightTimeline></FlightDetails>}
            {option.selfTransferNote && <ConnectionNote>{option.selfTransferNote}</ConnectionNote>}
            <OfferActions>
            {option.choice && onDecision && <DecisionActions compact labelConfirm choice={option.choice} status={option.status ?? 'candidate'} onDecision={onDecision} />}
            {(option.bookingUrl || option.fallbackUrl) && <OfferLink href={option.bookingUrl || option.fallbackUrl} rel="noreferrer" target="_blank">Выбрать на Tutu <ExternalLink size={14} aria-hidden="true" /></OfferLink>}
            {option.choice && onShowOnGraph && <ShowOnMap type="button" onClick={() => onShowOnGraph(option.choice!)}><Map size={14} aria-hidden="true" /> Показать на схеме</ShowOnMap>}
            </OfferActions>
          </OfferCard>})}
          {!transport.options?.length && <EmptyDetails>На выбранную дату Tutu не вернул доступных предложений этого типа.</EmptyDetails>}
        </OfferList>
      </>}
    </Drawer>
  );
}

const Drawer = styled.aside<{ $open: boolean; $width: number }>`
  position: absolute;
  z-index: 15;
  top: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  width: ${props => props.$width}px;
  max-width: calc(100% - 24px);
  padding: 18px;
  border: 1px solid #e1e7ee;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 18px 50px rgba(33, 48, 74, 0.16);
  backdrop-filter: blur(18px);
  opacity: ${props => (props.$open ? 1 : 0)};
  transform: translateX(${props => (props.$open ? '0' : '24px')});
  pointer-events: ${props => (props.$open ? 'auto' : 'none')};
  transition: opacity 180ms cubic-bezier(.2, .8, .2, 1), transform 180ms cubic-bezier(.2, .8, .2, 1);
  @media (prefers-reduced-motion: reduce) { transition: none; }
`;
const ResizeHandle = styled.div`
  position: absolute; z-index: 1; top: 50%; left: -10px; display: grid; place-items: center; width: 20px; height: 72px; border-radius: 10px; cursor: col-resize; touch-action: none; transform: translateY(-50%);
  &::after { width: 5px; height: 38px; border: 1px solid #d6e0ec; border-radius: 5px; background: #b7c8dc; box-shadow: 0 1px 5px #253c5a26; content: ''; }
  &:hover::after, &:focus-visible::after { background: #146ff5; border-color: #146ff5; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 1px; }
`;
const DrawerHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  h2 { margin: 2px 0 0; color: #202838; font-size: 17px; letter-spacing: -0.02em; }
`;
const Eyebrow = styled.p`
  margin: 0;
  color: #8d98a8;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
`;
const IconButton = styled.button`
  display: grid; flex: 0 0 36px; width: 36px; height: 36px; place-items: center; border: 0; border-radius: 10px; color: #718097; background: #f5f7fa; cursor: pointer;
  &:hover { background: #eaf1fa; color: #145bcc; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;
const Summary = styled.section`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 18px;
  padding: 14px;
  border: 1px solid #cfe4ff;
  border-radius: 13px;
  background: #f8fbff;
`;
const IconBadge = styled.span`
  display: grid; width: 38px; height: 38px; place-items: center; border-radius: 11px; color: #146ff5; background: #e8f2ff;
`;
const Subtitle = styled.p`
  margin: 0 0 6px; color: #526076; font-size: 12px; font-weight: 650;
`;
const Status = styled.span`
  display: inline-flex; align-items: center; gap: 3px; padding: 4px 6px; border-radius: 6px; color: #078456; background: #e7f8ef; font-size: 9px;
`;
const Details = styled.section`
  margin-top: 22px;
  h3 { margin: 0 0 10px; color: #334055; font-size: 12px; }
`;
const HotelSection = styled.section`
  display: grid; align-content: start; gap: 10px; min-height: 0; margin-top: 20px; overflow-y: auto;
  .hotel-heading h3 { color: #233750; font-size: 15px; } .hotel-heading span { color: #718198; font-size: 11px; }
`;
const HotelOffer = styled.article`
  display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; padding: 11px; border: 1px solid #dfe8f3; border-radius: 12px; background: #fff;
  img { width: 68px; height: 68px; border-radius: 9px; object-fit: cover; }
  strong { color: #263a53; font-size: 13px; line-height: 1.35; } p { margin: 4px 0; color: #718198; font-size: 11px; line-height: 1.4; }
  b { color: #213650; font-size: 13px; } small { color: #718198; font-size: 10px; font-weight: 400; }
  .hotel-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
  button, a { padding: 7px 9px; border: 1px solid #b8dfcd; border-radius: 8px; color: #087c59; background: #f3fbf6; font-size: 11px; font-weight: 700; cursor: pointer; }
  a { border-color: #ffd1bc; color: #c94818; background: #fff9f5; }
  button:focus-visible, a:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  button:disabled { opacity: .5; cursor: not-allowed; }
`;
const HotelSearchButton = styled.button`
  min-height: 38px; padding: 8px 12px; border: 1px solid #b8d6ff; border-radius: 9px; color: #0756c9; background: #edf5ff; font-size: 12px; font-weight: 700; cursor: pointer;
  &:disabled { opacity: .5; cursor: not-allowed; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;
const DetailRow = styled.div`
  display: grid; gap: 4px; padding: 11px 0; border-bottom: 1px solid #edf0f4;
  span { color: #99a3b1; font-size: 10px; }
  strong { color: #4e5b6f; font-size: 12px; line-height: 1.4; }
`;
const EmptyDetails = styled.p`
  margin: 0; color: #8c97a8; font-size: 11px; line-height: 1.5;
`;
const TutuLink = styled.a`
  display: flex; align-items: center; justify-content: center; gap: 7px; margin-top: 18px; padding: 11px; border-radius: 10px; color: #fff; background: #ff6b32; font-size: 12px; font-weight: 750; text-decoration: none;
`;
const HotelDecision = styled.button`
  margin: 18px 0 8px; padding: 11px; border: 1px solid #146ff5; border-radius: 10px;
  background: #edf5ff; color: #0756c9; font-size: 12px; font-weight: 700; cursor: pointer;
`;
const TransportLead = styled.p`
  margin: 10px 0 0; color: #69798e; font-size: 12px; line-height: 1.45;
`;
const OfferList = styled.div`
  display: grid; align-content: start; gap: 12px; min-height: 0; margin: 16px -6px 0; padding: 2px 6px 14px; overflow-y: auto;
`;
const OfferCard = styled.article`
  min-width: 0; padding: 15px; border: 1px solid #dbe5f1; border-radius: 14px; background: #fff; box-shadow: 0 4px 14px #253b5e0a; transition: border-color 180ms cubic-bezier(.2, .8, .2, 1), box-shadow 180ms cubic-bezier(.2, .8, .2, 1);
  &:hover, &:focus-within, &:focus-visible { border-color: #7fb1f2; box-shadow: 0 0 0 2px #dcecff, 0 8px 20px #204a7c12; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { transition: none; }
`;
const OfferTop = styled.div`
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  > div:first-child { min-width: 0; }
`;
const OfferCarrier = styled.strong`
  display: block; color: #293a52; font-size: 13px; line-height: 1.35; overflow-wrap: anywhere;
`;
const OfferStatus = styled.span<{ $status: TravelNodeData['status'] }>`
  display: inline-flex; margin-top: 6px; padding: 3px 7px; border-radius: 6px; color: ${props => props.$status === 'selected' ? '#08724d' : props.$status === 'rejected' ? '#a04444' : '#55718f'}; background: ${props => props.$status === 'selected' ? '#e5f7ee' : props.$status === 'rejected' ? '#fff0f0' : '#f0f4f8'}; font-size: 10px; font-weight: 700;
`;
const OfferPrice = styled.div`
  flex-shrink: 0; display: grid; gap: 2px; text-align: right;
  strong { color: #172a45; font-size: 19px; line-height: 1.2; letter-spacing: -.025em; white-space: nowrap; }
  span { color: #74849a; font-size: 10px; }
`;
const OfferSchedule = styled.div`
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(48px, .7fr) minmax(0, 1fr); align-items: end; gap: 7px; margin-top: 18px;
  > div:not(:nth-child(2)) { display: grid; gap: 2px; min-width: 0; }
  small { color: #718196; font-size: 10px; }
  strong { color: #1f304a; font-size: 18px; line-height: 1.2; letter-spacing: -.025em; overflow-wrap: anywhere; }
  > div > span { color: #6d7f95; font-size: 11px; }
  .arrival { text-align: right; }
`;
const JourneyLength = styled.div`
  display: grid; gap: 5px; align-self: center; margin-top: 11px; text-align: center;
  span { color: #627891; font-size: 10px; white-space: nowrap; }
  div { display: flex; align-items: center; color: #8ca9cd; }
  i { flex: 1; border-top: 1px dashed #b6c8dd; }
`;
const OfferLocations = styled.div`
  display: grid; gap: 5px; margin-top: 13px;
  p { display: flex; align-items: flex-start; gap: 7px; color: #52657d; font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
  svg { flex: 0 0 auto; margin-top: 1px; color: #7195c4; }
`;
const OfferMeta = styled.p`
  margin-top: 10px; color: #718398; font-size: 10px; line-height: 1.4;
  .touch-hint { display: none; }
  @media (max-width: 760px) { .mouse-hint { display: none; } .touch-hint { display: inline; } }
`;
const OfferLink = styled.a`
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 36px; padding: 7px 10px; border: 1px solid #ffd1bc; border-radius: 9px; color: #c94818; background: #fff9f5; font-size: 11px; font-weight: 750; text-decoration: none;
  &:hover { background: #ffefe6; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
`;

const ConnectionNote = styled.div`
  margin-top: 10px; padding: 9px 10px; border-radius: 9px; background: #eef5fe;
  color: #315e9d; font-size: 11px; line-height: 1.45;
  p { margin: 4px 0 0; }
`;
const FlightTimeline = styled.ol`
  display: grid; gap: 12px; margin: 12px 0 0; padding-left: 16px;
  color: #526076; font-size: 11px; line-height: 1.5;
  p { margin: 3px 0 0; }
  strong { color: #334055; }
`;
const FlightDetails = styled.details`
  margin-top: 11px; color: #3569ad; font-size: 11px;
  summary { cursor: pointer; font-weight: 700; }
  summary:focus-visible { outline: 2px solid #146ff5; outline-offset: 3px; }
`;

const OfferActions = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; padding-top: 13px; border-top: 1px solid #edf1f6;
  button { min-height: 36px; padding: 7px 10px; border-radius: 9px; font-size: 11px; }
`;
const ShowOnMap = styled.button`
  display: none; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 7px 10px; border: 1px solid #cfe0f8; border-radius: 9px; color: #145bcc; background: #f2f7ff; font-size: 11px; font-weight: 700; cursor: pointer;
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  @media (max-width: 760px) { display: inline-flex; }
`;
