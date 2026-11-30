import { BedDouble, Building2, Check, ExternalLink, MapPin, Plane, Sparkles, X } from 'lucide-react';
import styled from 'styled-components';

import { formatAirportTime, formatMinutes } from '@/domain/travel-graph/flightConnections';

import { DecisionActions } from '@/features/travel-planner/graph/DecisionActions';
import type { TransportChoice, TransportDecision } from '@/domain/travel-graph/transportDecisions';
import type { HotelChoice } from '@/domain/travel-graph/hotelDecisions';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

type InspectorDrawerProps = {
  node?: TravelNodeData;
  transport?: TransportEdgeData;
  onClose: () => void;
  onDecision?: (choice: TransportChoice, decision: TransportDecision) => void;
  onHotelDecision?: (choice: HotelChoice, selected: boolean) => void;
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
  activity: Sparkles,
  return: Plane,
};

export function InspectorDrawer({ node, transport, onClose, onDecision, onHotelDecision }: InspectorDrawerProps) {
  const Icon = node ? icons[node.kind] : MapPin;
  const open = Boolean(node || transport);

  return (
    <Drawer $open={open}>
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
        <TransportLead>Конкретные предложения на выбранную дату. Цена и наличие могут измениться на странице оформления.</TransportLead>
        <OfferList>
          {transport.options?.map(option => <OfferCard key={option.id}>
            <OfferTop><strong>{option.label}</strong><b>{option.price}</b></OfferTop>
            <OfferRoute>Цена за весь маршрут{option.displayedOnGraph ? ' · Показан на графе' : ''}</OfferRoute>
            {option.status && <ConnectionNote>{statusLabels[option.status]}</ConnectionNote>}
            {option.connectionSummary && <ConnectionNote>{option.connectionSummary}</ConnectionNote>}
            {option.connectionSummary && <OfferRoute>Время местное для каждого аэропорта</OfferRoute>}
            <OfferTime>{formatAirportTime(option.departureAt)} → {formatAirportTime(option.arrivalAt)} · {option.duration}</OfferTime>
            {(option.from || option.to) && <OfferRoute>{option.from} → {option.to}</OfferRoute>}
            {option.segments && option.segments.length > 0 && <FlightTimeline aria-label="Сегменты перелёта">
              {option.segments.map((segment, index) => <li key={index}>
                <strong>{segment.from.label} → {segment.to.label}</strong>
                <p>{[segment.carrier, segment.number].filter(Boolean).join(' · ')}</p>
                <p>{formatAirportTime(segment.departureAt)} → {formatAirportTime(segment.arrivalAt)}{segment.durationMin !== undefined ? ` · ${formatMinutes(segment.durationMin)}` : ''}</p>
                {option.connections?.[index] && <ConnectionNote>
                  Пересадка: {option.connections[index].arrivalAirport}
                  {option.connections[index].waitMinutes !== undefined ? ` · ${formatMinutes(option.connections[index].waitMinutes)}` : ' · Время не указано'}
                  {option.connections[index].airportChanged && <p>Смена аэропорта: следующий вылет из {option.connections[index].departureAirport}</p>}
                </ConnectionNote>}
              </li>)}
            </FlightTimeline>}
            {option.selfTransferNote && <ConnectionNote>{option.selfTransferNote}</ConnectionNote>}
            <OfferActions>
            {(option.bookingUrl || option.fallbackUrl) && <OfferLink href={option.bookingUrl || option.fallbackUrl} rel="noreferrer" target="_blank">Выбрать на Tutu <ExternalLink size={13} /></OfferLink>}
            {option.choice && onDecision && <DecisionActions compact labelConfirm choice={option.choice} status={option.status ?? 'candidate'} onDecision={onDecision} />}
            </OfferActions>
          </OfferCard>)}
          {!transport.options?.length && <EmptyDetails>На выбранную дату Tutu не вернул доступных предложений этого типа.</EmptyDetails>}
        </OfferList>
      </>}
    </Drawer>
  );
}

const Drawer = styled.aside<{ $open: boolean }>`
  position: absolute;
  z-index: 15;
  top: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  width: 316px;
  padding: 18px;
  border: 1px solid #e1e7ee;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 18px 50px rgba(33, 48, 74, 0.16);
  backdrop-filter: blur(18px);
  opacity: ${props => (props.$open ? 1 : 0)};
  transform: translateX(${props => (props.$open ? '0' : '24px')});
  pointer-events: ${props => (props.$open ? 'auto' : 'none')};
  transition: 180ms ease;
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
  display: grid; width: 28px; height: 28px; place-items: center; border: 0; border-radius: 8px; color: #718097; background: #f5f7fa; cursor: pointer;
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
  margin: 14px 0 0; color: #7b8798; font-size: 11px; line-height: 1.45;
`;
const OfferList = styled.div`
  display: grid; gap: 10px; margin-top: 15px; overflow-y: auto;
`;
const OfferCard = styled.article`
  padding: 12px; border: 1px solid #e0e7ef; border-radius: 12px; background: #fff;
`;
const OfferTop = styled.div`
  display: flex; justify-content: space-between; gap: 8px; color: #334055; font-size: 11px;
  b { color: #146ff5; white-space: nowrap; }
`;
const OfferTime = styled.p`
  margin: 7px 0 0; color: #5c697d; font-size: 11px; font-weight: 650;
`;
const OfferRoute = styled.p`
  margin: 5px 0 0; color: #929cab; font-size: 9px; line-height: 1.35;
`;
const OfferLink = styled.a`
  display: inline-flex; align-items: center; gap: 5px; margin-top: 9px; color: #ff6b32; font-size: 10px; font-weight: 750; text-decoration: none;
`;

const ConnectionNote = styled.div`
  margin-top: 8px; padding: 7px 9px; border-radius: 7px; background: #eaf3ff;
  color: #146ff5; font-size: 10px; line-height: 1.5;
  p { margin: 4px 0 0; }
`;
const FlightTimeline = styled.ol`
  display: grid; gap: 12px; margin: 12px 0 0; padding-left: 16px;
  color: #526076; font-size: 10px; line-height: 1.5;
  p { margin: 3px 0 0; }
  strong { color: #334055; }
`;

const OfferActions = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px;
`;
