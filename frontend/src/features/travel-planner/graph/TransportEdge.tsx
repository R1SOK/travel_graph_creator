import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';
import { CircleCheck, Plane, Route } from 'lucide-react';
import styled from 'styled-components';

import type { TransportEdgeData } from '@/domain/travel-graph/types';

type TransportEdgeProps = EdgeProps & { data: TransportEdgeData };

export function TransportEdge({ data, ...props }: TransportEdgeProps) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  });
  const selected = data.status === 'selected';

  return (
    <>
      <BaseEdge path={path} style={{ stroke: selected ? '#0eaf74' : '#8abfff', strokeWidth: selected ? 2.5 : 2 }} />
      <EdgeLabelRenderer>
        <EdgeCard
          $selected={selected}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          {data.mode === 'transfer' ? <Route size={13} /> : <Plane size={13} />}
          <span>{data.label}</span>
          {selected && <CircleCheck className="confirmation" size={12} aria-label="Входит в выбранный маршрут" />}
          {data.price && <b>{data.price}</b>}
          {data.duration && <small>{data.duration}</small>}
        </EdgeCard>
      </EdgeLabelRenderer>
    </>
  );
}

const EdgeCard = styled.div<{ $selected: boolean }>`
  position: absolute;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid ${props => (props.$selected ? '#9bdfc0' : '#c8defc')};
  border-radius: 9px;
  color: ${props => (props.$selected ? '#078456' : '#146ff5')};
  background: #fff;
  box-shadow: 0 5px 14px rgba(38, 61, 93, 0.1);
  font-size: 10px;
  font-weight: 700;
  pointer-events: all;

  b {
    color: #263348;
    font-size: 10px;
  }

  small {
    color: #7d899b;
    font-size: 9px;
    white-space: nowrap;
  }

  .confirmation {
    flex: 0 0 auto;
  }
`;
