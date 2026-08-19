import { Handle, Position, type NodeProps } from '@xyflow/react';
import { BedDouble, Building2, MapPin, Plane, Sparkles } from 'lucide-react';
import styled, { css } from 'styled-components';

import type { TravelNodeData } from '@/domain/travel-graph/types';

type TravelGraphNodeProps = NodeProps & { data: TravelNodeData };

const iconByKind = {
  origin: MapPin,
  city: Building2,
  airport: Plane,
  hotel: BedDouble,
  activity: Sparkles,
  return: Plane,
};

export function TravelLocationNode({ data, selected }: TravelGraphNodeProps) {
  const Icon = iconByKind[data.kind];
  const hasImage = Boolean(data.image);

  return (
    <NodeCard $status={data.status} $selected={selected} $hasImage={hasImage}>
      <Handle position={Position.Left} type="target" />
      <NodeTopline>
        <IconBadge $status={data.status}>
          <Icon size={14} strokeWidth={2.2} />
        </IconBadge>
        {data.kind === 'city' && <NodePill>город</NodePill>}
      </NodeTopline>
      <NodeContent>
        {hasImage && <ImagePlaceholder $image={data.image!} aria-hidden="true" />}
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
      <Handle position={Position.Right} type="source" />
    </NodeCard>
  );
}

const statusStyles = {
  candidate: css`
    --accent: #146ff5;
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
  unavailable: css`
    --accent: #a8b0bd;
    --accent-soft: #f5f6f8;
    --card-border: #e2e6eb;
  `,
};

const NodeCard = styled.article<{ $status: TravelNodeData['status']; $selected: boolean; $hasImage: boolean }>`
  ${props => statusStyles[props.$status]}
  position: relative;
  width: ${props => (props.$hasImage ? '180px' : '158px')};
  min-height: 112px;
  padding: 12px;
  border: 1px solid var(--card-border);
  border-radius: 16px;
  background: #fff;
  box-shadow: ${props => (props.$selected ? '0 0 0 3px rgba(20, 111, 245, 0.14)' : '0 7px 22px rgba(31, 42, 57, 0.07)')};
  cursor: grab;
  transition: box-shadow 160ms ease, transform 160ms ease, border-color 160ms ease;

  &:hover {
    transform: translateY(-2px);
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
`;

const ImagePlaceholder = styled.span<{ $image: NonNullable<TravelNodeData['image']> }>`
  flex: 0 0 auto;
  width: 42px;
  height: 47px;
  border-radius: 10px;
  background: ${props => {
    const images = {
      samara: 'linear-gradient(150deg, #86b8e8 0%, #e8c39d 45%, #375b86 100%)',
      bangkok: 'linear-gradient(150deg, #e8c495 0%, #9e6a38 45%, #315173 100%)',
      phuket: 'linear-gradient(150deg, #98d9d8 0%, #f1d49e 50%, #2485a4 100%)',
      hotel: 'linear-gradient(150deg, #d8b58b 0%, #f2e7d6 45%, #7e9fb0 100%)',
    };
    return images[props.$image];
  }};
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
