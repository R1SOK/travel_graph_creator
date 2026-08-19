import { BedDouble, Building2, Check, ExternalLink, MapPin, Plane, Sparkles, X } from 'lucide-react';
import styled from 'styled-components';

import type { TransportEdgeData, TravelNodeData } from '@/domain/travel-graph/types';

type InspectorDrawerProps = {
  node?: TravelNodeData;
  transport?: TransportEdgeData;
  onClose: () => void;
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
};

const icons = {
  origin: MapPin,
  city: Building2,
  airport: Plane,
  hotel: BedDouble,
  activity: Sparkles,
  return: Plane,
};

export function InspectorDrawer({ node, transport, onClose }: InspectorDrawerProps) {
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
            <Status><Check size={12} /> {statusLabels[node.status]}</Status>
          </div>
        </Summary>
        <Details>
          <h3>Детали</h3>
          {node.detail && <DetailRow><span>Описание</span><strong>{node.detail}</strong></DetailRow>}
          {node.duration && <DetailRow><span>Время</span><strong>{node.duration}</strong></DetailRow>}
          {node.price && <DetailRow><span>Стоимость</span><strong>{node.price}</strong></DetailRow>}
          {!node.detail && !node.duration && !node.price && <EmptyDetails>Дополнительные данные для этой точки пока не загружены.</EmptyDetails>}
        </Details>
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
            <OfferTime>{formatDateTime(option.departureAt)} → {formatDateTime(option.arrivalAt)} · {option.duration}</OfferTime>
            {(option.from || option.to) && <OfferRoute>{option.from} → {option.to}</OfferRoute>}
            {(option.bookingUrl || option.fallbackUrl) && <OfferLink href={option.bookingUrl || option.fallbackUrl} rel="noreferrer" target="_blank">Выбрать на Tutu <ExternalLink size={13} /></OfferLink>}
          </OfferCard>)}
          {!transport.options?.length && <EmptyDetails>На выбранную дату Tutu не вернул доступных предложений этого типа.</EmptyDetails>}
        </OfferList>
      </>}
    </Drawer>
  );
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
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
