import { TravelIcon } from '../vibe/TravelIcon';
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { BedDouble, Building2, Check, MapPin, Plane, X } from 'lucide-react';
import { useEffect } from 'react';
import styled, { css, keyframes } from 'styled-components';

import type { TravelNodeData } from '@/domain/travel-graph/types';

type TravelGraphNodeProps = NodeProps & { data: TravelNodeData };

const iconByKind = {
  origin: MapPin,
  city: Building2,
  airport: Plane,
  hotel: BedDouble,
  activity: TravelIcon,
  return: Plane,
};

export function TravelLocationNode({ id, data, selected }: TravelGraphNodeProps) {
  const Icon = iconByKind[data.kind];
  const hasImage = Boolean(data.imageUrl);
  const isCity = Boolean(data.nodeId && (data.kind === 'city' || data.kind === 'origin'));
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => { updateNodeInternals(id); }, [id, data.status, data.introDelayMs, updateNodeInternals]);

  return (
    <NodeCard $status={data.status} $selected={selected} $highlighted={Boolean(data.highlighted)} $hasImage={hasImage} $introDelay={data.introDelayMs} $exiting={data.exiting} onAnimationEnd={() => updateNodeInternals(id)}>
      {([Position.Top, Position.Bottom, Position.Left, Position.Right] as const).map(position => (
        <span key={position} className={`connector-wrap connector-${position}`}>
          <Handle id={`target-${position}`} position={position} type="target" isConnectable={false} style={{ pointerEvents: 'none' }} />
          <Handle id={`source-${position}`} position={position} type="source" isConnectable={isCity} className={isCity ? 'city-connector' : undefined}
            role={isCity ? 'button' : undefined} tabIndex={isCity ? 0 : -1} aria-label={isCity ? `Добавить действие к городу ${data.title}` : undefined}
            aria-describedby={isCity ? `${id}-connector-${position}-tip` : undefined}
            onClick={event => { if (!isCity) return; event.stopPropagation(); data.onCityHandleClick?.(id, event.currentTarget.getBoundingClientRect()); }}
            onKeyDown={event => { if (isCity && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); data.onCityHandleClick?.(id, event.currentTarget.getBoundingClientRect()); } }} />
          {isCity && <span id={`${id}-connector-${position}-tip`} role="tooltip" className="connector-tip"><strong>Добавить к маршруту</strong><span>Нажмите для запроса или перетащите к другому городу</span></span>}
        </span>
      ))}
      {isCity && <CityActions className="nodrag nopan" onPointerDown={event => event.stopPropagation()}>
        <button type="button" aria-label={data.cityConfirmed ? `Снять подтверждение города ${data.title}` : `Подтвердить город ${data.title}`} aria-pressed={Boolean(data.cityConfirmed)} title={data.cityConfirmed ? 'Снять подтверждение города' : 'Подтвердить город'} onClick={event => { event.stopPropagation(); data.onCityConfirm?.(id, !data.cityConfirmed); }}><Check size={14} /></button>
        <button type="button" aria-label={`Удалить город ${data.title}`} title="Удалить город" onClick={event => { event.stopPropagation(); data.onCityRemove?.(id); }}><X size={14} /></button>
      </CityActions>}
      <NodeTopline>
        <IconBadge $status={data.status}>
          <Icon size={14} strokeWidth={2.2} />
        </IconBadge>
        {data.kind === 'city' && <NodePill>{data.cityConfirmed ? 'подтверждён' : 'город'}</NodePill>}
      </NodeTopline>
      <NodeContent>
        {hasImage && <NodePhoto alt="" src={data.imageUrl} />}
        <div>
          <NodeTitle>{data.title}</NodeTitle>
          {data.subtitle && <NodeSubtitle>{data.subtitle}</NodeSubtitle>}
          {data.detail && <NodeDetail>{data.detail}</NodeDetail>}
        </div>
      </NodeContent>
      {(data.price || data.duration) && (
        <NodeFooter>
          {data.price && <Price $status={data.status}>{data.price}</Price>}
          {data.duration && <Duration>{data.duration}</Duration>}
        </NodeFooter>
      )}
      {data.hotelChoice && data.onHotelDecision && <HotelButton className="nodrag nopan" type="button" $confirmed={data.status === 'selected'} disabled={data.hotelDecisionDisabled} aria-pressed={data.status === 'selected'} onClick={event => {
        event.stopPropagation();
        data.onHotelDecision?.(data.hotelChoice!, data.status !== 'selected');
      }}>
        <Check size={13} aria-hidden="true" />{data.status === 'selected' ? 'Подтверждён · отменить' : 'Подтвердить отель'}
      </HotelButton>}
      {data.kind === 'city' && data.nodeId && data.onHotelSearch && <CityHotelButton className="nodrag nopan" type="button" disabled={data.hotelDecisionDisabled} onClick={event => { event.stopPropagation(); data.onHotelSearch?.(data.nodeId!); }}><BedDouble size={13} /> Подобрать проживание</CityHotelButton>}
    </NodeCard>
  );
}

const statusStyles = {
  candidate: css`
    --accent: var(--theme-accent, #146ff5);
    --accent-soft: #eaf3ff;
    --card-border: #b8d6ff;
  `,
  selected: css`
    --accent: #0eaf74;
    --accent-soft: #e9f9f1;
    --card-border: #9bdfc0;
  `,
  alternative: css`
    --accent: #8b95a8;
    --accent-soft: #f5f7fa;
    --card-border: #e1e6ed;
  `,
  rejected: css`
    --accent: #9a6262;
    --accent-soft: #fff1f1;
    --card-border: #e8caca;
  `,
  unavailable: css`
    --accent: #a8b0bd;
    --accent-soft: #f5f6f8;
    --card-border: #e2e6eb;
  `,
};

const arrive = keyframes`
  0% { opacity: 0; transform: translateX(-22px) scale(.92); filter: blur(5px); }
  65% { opacity: 1; transform: translateX(3px) scale(1.025); filter: blur(0); }
  100% { opacity: 1; transform: translateX(0) scale(1); filter: blur(0); }
`;
const NodeCard = styled.article<{ $status: TravelNodeData['status']; $selected: boolean; $highlighted: boolean; $hasImage: boolean; $introDelay?: number; $exiting?: boolean }>`
  ${props => statusStyles[props.$status]}
  position: relative;
  width: ${props => (props.$hasImage ? '180px' : '158px')};
  min-height: 112px;
  padding: 12px;
  border: 1px solid ${props => props.$highlighted ? '#146ff5' : 'var(--card-border)'};
  border-radius: 16px;
  background: ${props => props.$status === 'selected' ? '#f0fbf5' : '#fff'};
  box-shadow: ${props => (props.$highlighted ? '0 0 0 3px rgba(20, 111, 245, 0.18), 0 8px 24px rgba(20, 111, 245, 0.12)' : props.$selected ? '0 0 0 3px rgba(20, 111, 245, 0.14)' : '0 7px 22px rgba(31, 42, 57, 0.07)')};
  cursor: grab;
  opacity: ${props => props.$exiting ? 0 : 1};
  pointer-events: ${props => props.$exiting ? 'none' : 'auto'};
  transition: opacity 320ms cubic-bezier(.4, 0, 1, 1), background-color 380ms cubic-bezier(.2, .8, .2, 1), box-shadow 160ms ease, transform 160ms ease, border-color 380ms cubic-bezier(.2, .8, .2, 1);
  ${props => props.$introDelay !== undefined && css`animation: ${arrive} 580ms cubic-bezier(.16, 1, .3, 1) ${props.$introDelay}ms backwards;`}
  @media (prefers-reduced-motion: reduce) { animation: none; transition: none; }

  &:hover {
    box-shadow: 0 12px 28px rgba(31, 42, 57, 0.12);
  }

  &:active {
    cursor: grabbing;
  }

  .react-flow__handle {
    width: 7px;
    height: 7px;
    border: 1px solid var(--card-border);
    background: #fff;
  }
  .city-connector { width: 12px; height: 12px; z-index: 3; cursor: crosshair; }
  .city-connector:hover, .city-connector:focus-visible { width: 18px; height: 18px; border-color: #146ff5; outline: 2px solid #d5e8ff; background: #eaf3ff; }
  .city-connector:hover::after, .city-connector:focus-visible::after { position: absolute; inset: 0; display: grid; place-items: center; color: #146ff5; content: '+'; font-size: 15px; line-height: 1; }
  .connector-tip { position: absolute; z-index: 20; display: none; width: 220px; padding: 10px 12px; border: 1px solid #d5e5f8; border-radius: 12px; background: #fff; box-shadow: 0 8px 26px #1a3e6926; color: #465e7a; font-size: 12px; line-height: 1.4; pointer-events: none; }
  .connector-tip strong, .connector-tip span { display: block; }
  .connector-tip strong { margin-bottom: 3px; color: #1d395a; font-size: 12px; }
  .city-connector:hover + .connector-tip, .city-connector:focus-visible + .connector-tip { display: block; }
  .connector-top .connector-tip { bottom: calc(100% + 15px); left: 50%; transform: translateX(-50%); }
  .connector-bottom .connector-tip { top: calc(100% + 15px); left: 50%; transform: translateX(-50%); }
  .connector-left .connector-tip { right: calc(100% + 15px); top: 50%; transform: translateY(-50%); }
  .connector-right .connector-tip { left: calc(100% + 15px); top: 50%; transform: translateY(-50%); }

`;

const CityActions = styled.div`
  position: absolute; z-index: 5; top: -13px; right: -9px; display: flex; gap: 4px; opacity: 0; pointer-events: none;
  ${NodeCard}:hover &, ${NodeCard}:focus-within & { opacity: 1; pointer-events: auto; }
  button { display: grid; place-items: center; width: 27px; height: 27px; border: 1px solid #cfe0f3; border-radius: 8px; color: #336cad; background: #fff; box-shadow: 0 3px 10px #25446b1a; cursor: pointer; }
  button[aria-pressed='true'] { color: #087c59; background: #e8f8ef; border-color: #a7dbbf; }
  button:last-child { color: #a04444; }
  button:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  @media (hover: none) { opacity: 1; pointer-events: auto; }
`;

const NodeTopline = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
`;

const IconBadge = styled.span<{ $status: TravelNodeData['status'] }>`
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 9px;
  color: var(--accent);
  background: var(--accent-soft);
`;

const NodePill = styled.span`
  color: #8691a3;
  font-size: 10px;
  font-weight: 650;
`;

const NodeContent = styled.div`
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  > div { min-width: 0; overflow-wrap: anywhere; }
`;

const NodePhoto = styled.img`
  flex: 0 0 auto;
  width: 42px;
  height: 47px;
  object-fit: cover;
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.42);
`;

const NodeTitle = styled.h3`
  margin: 0;
  color: #202838;
  font-size: 13px;
  font-weight: 750;
  letter-spacing: -0.01em;
`;

const NodeSubtitle = styled.p`
  margin: 2px 0 0;
  color: #788397;
  font-size: 11px;
  font-weight: 600;
`;

const NodeDetail = styled.p`
  margin: 4px 0 0;
  color: #8c96a6;
  font-size: 10px;
`;

const NodeFooter = styled.div`
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
`;

const Price = styled.strong<{ $status: TravelNodeData['status'] }>`
  color: var(--accent);
  font-size: 11px;
`;

const Duration = styled.span`
  color: #8c96a6;
  font-size: 10px;
  white-space: nowrap;
`;

const HotelButton = styled.button<{ $confirmed: boolean }>`
  display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; min-height: 32px; margin-top: 10px; padding: 5px; border: 1px solid ${props => props.$confirmed ? '#9bdfc0' : '#b8d6ff'}; border-radius: 8px; color: ${props => props.$confirmed ? '#08784f' : '#0756c9'}; background: ${props => props.$confirmed ? '#e9f9f1' : '#edf5ff'}; font-size: 10px; font-weight: 700; cursor: pointer;
  &:hover:not(:disabled) { filter: brightness(.97); }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .55; cursor: not-allowed; }
`;

const CityHotelButton = styled.button`
  display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; margin-top: 10px; padding: 8px 4px; border: 1px solid #b8d6ff; border-radius: 8px; background: #edf5ff; color: #0756c9; font-size: 10px; font-weight: 700; cursor: pointer;
  opacity: 0; position: absolute; top: 100%; left: 0; margin-top: 0; pointer-events: none;
  ${NodeCard}:hover &, ${NodeCard}:focus-within & { opacity: 1; pointer-events: auto; }
  &:focus-visible { opacity: 1; outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .5; cursor: not-allowed; }
  @media (hover: none) { position: static; opacity: 1; pointer-events: auto; }
`;
