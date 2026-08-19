import { Check, ChevronRight, Heart, MapPin, Plane, Star, X } from 'lucide-react';
import styled from 'styled-components';

import type { TravelNodeData } from '@/domain/travel-graph/types';

type InspectorDrawerProps = {
  node?: TravelNodeData;
  selectedRoute: 'bangkok-phuket' | 'phuket-only';
  onClose: () => void;
  onSelectRoute: (route: 'bangkok-phuket' | 'phuket-only') => void;
};

export function InspectorDrawer({ node, selectedRoute, onClose, onSelectRoute }: InspectorDrawerProps) {
  const isBangkok = node?.title.includes('Бангкок');
  const isPhuket = node?.title.includes('Пхукет');
  const title = node ? node.title : 'Выбранный маршрут';

  return (
    <Drawer $open={Boolean(node)}>
      <DrawerHeader>
        <div><Eyebrow>{isPhuket ? 'Город и проживание' : 'Вариант путешествия'}</Eyebrow><h2>{title}</h2></div>
        <IconButton aria-label="Закрыть" onClick={onClose}><X size={17} /></IconButton>
      </DrawerHeader>
      <RouteSummary>
        <RouteTop><span>{selectedRoute === 'bangkok-phuket' ? 'Бангкок → Пхукет' : 'Только Пхукет'}</span><Status><Check size={12} /> Рассматриваем</Status></RouteTop>
        <p>{selectedRoute === 'bangkok-phuket' ? '7–9 дней · 1 человек · 1 пересадка' : '5–7 дней · 1 человек · больше моря'}</p>
        <RoutePrice>от {selectedRoute === 'bangkok-phuket' ? '73 830' : '47 170'} ₽ <small>на человека</small></RoutePrice>
      </RouteSummary>

      {(isBangkok || isPhuket) && <Section>
        <SectionTitle>Почему этот вариант</SectionTitle>
        <InfoLine><MapPin size={15} /> {isPhuket ? 'Пляжный отдых, отели и острова рядом' : 'Удобная точка входа и городской отдых'}</InfoLine>
        <InfoLine><Plane size={15} /> Реальные варианты перелёта доступны через Tutu</InfoLine>
      </Section>}

      <Section>
        <SectionTitle>{node?.kind === 'hotel' ? 'Лучшие отели' : 'Ближайшие решения'}</SectionTitle>
        <Option onClick={() => onSelectRoute('bangkok-phuket')} $active={selectedRoute === 'bangkok-phuket'}>
          <OptionImage $variant="bangkok" />
          <div><b>Бангкок + Пхукет</b><span>город и море · от 73 830 ₽</span></div><ChevronRight size={15} />
        </Option>
        <Option onClick={() => onSelectRoute('phuket-only')} $active={selectedRoute === 'phuket-only'}>
          <OptionImage $variant="phuket" />
          <div><b>Только Пхукет</b><span>больше моря · от 47 170 ₽</span></div><ChevronRight size={15} />
        </Option>
        {node?.kind === 'hotel' && <Option $active={false}>
          <OptionImage $variant="hotel" />
          <div><b>Nai Harn Resort <Star size={11} fill="#ffb020" /></b><span>8,7 · от 2 950 ₽ / ночь</span></div><ChevronRight size={15} />
        </Option>}
      </Section>
      <PrimaryButton onClick={() => onSelectRoute(isBangkok ? 'bangkok-phuket' : 'phuket-only')}>{isPhuket ? 'Выбрать этот путь' : 'Продолжить маршрут'}<ChevronRight size={16} /></PrimaryButton>
      <SecondaryButton><Heart size={15} /> Сохранить в избранное</SecondaryButton>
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
const RouteSummary = styled.section`
  margin-top: 18px;
  padding: 13px;
  border: 1px solid #cfe4ff;
  border-radius: 13px;
  background: #f8fbff;
  p { margin: 7px 0; color: #78869a; font-size: 11px; }
`;
const RouteTop = styled.div`
  display: flex; align-items: center; justify-content: space-between; gap: 6px; color: #24334b; font-size: 12px; font-weight: 760;
`;
const Status = styled.span`
  display: inline-flex; align-items: center; gap: 3px; padding: 4px 5px; border-radius: 6px; color: #078456; background: #e7f8ef; font-size: 9px; white-space: nowrap;
`;
const RoutePrice = styled.strong`
  color: #146ff5; font-size: 16px; small { color: #9ba4b2; font-size: 10px; font-weight: 500; }
`;
const Section = styled.section`
  margin-top: 20px;
`;
const SectionTitle = styled.h3`
  margin: 0 0 9px; color: #334055; font-size: 12px;
`;
const InfoLine = styled.p`
  display: flex; align-items: center; gap: 8px; margin: 7px 0; color: #6f7b8d; font-size: 11px; line-height: 1.35; svg { color: #146ff5; flex: 0 0 auto; }
`;
const Option = styled.button<{ $active: boolean }>`
  display: flex; width: 100%; align-items: center; gap: 9px; margin-top: 7px; padding: 7px; border: 1px solid ${props => (props.$active ? '#a7d1ff' : '#e5e9ef')}; border-radius: 11px; color: #253248; background: ${props => (props.$active ? '#f5faff' : '#fff')}; text-align: left; cursor: pointer;
  div { display: grid; gap: 3px; flex: 1; min-width: 0; }
  b { display: flex; align-items: center; gap: 3px; font-size: 11px; }
  span { overflow: hidden; color: #8b96a7; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
  > svg { color: #9aa5b5; }
`;
const OptionImage = styled.span<{ $variant: 'bangkok' | 'phuket' | 'hotel' }>`
  flex: 0 0 auto; width: 34px; height: 34px; border-radius: 8px;
  background: ${props => ({ bangkok: 'linear-gradient(150deg, #e8c495, #315173)', phuket: 'linear-gradient(150deg, #98d9d8, #f1d49e 50%, #2485a4)', hotel: 'linear-gradient(150deg, #d8b58b, #7e9fb0)' })[props.$variant]};
`;
const PrimaryButton = styled.button`
  display: flex; align-items: center; justify-content: center; gap: 7px; margin-top: auto; padding: 12px; border: 0; border-radius: 11px; color: #fff; background: linear-gradient(90deg, #ff6633, #ff8e2c); box-shadow: 0 8px 18px rgba(246, 99, 43, 0.24); font: 750 12px inherit; cursor: pointer;
`;
const SecondaryButton = styled.button`
  display: flex; align-items: center; justify-content: center; gap: 7px; margin-top: 8px; padding: 10px; border: 1px solid #e4e8ef; border-radius: 10px; color: #6f7b8d; background: #fff; font: 650 11px inherit; cursor: pointer;
`;
