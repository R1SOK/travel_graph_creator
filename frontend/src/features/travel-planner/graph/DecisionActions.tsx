import { Check, RotateCcw, X } from 'lucide-react';
import styled from 'styled-components';
import type { GraphStatus } from '@/domain/travel-graph/types';
import type { TransportChoice, TransportDecision } from '@/domain/travel-graph/transportDecisions';

type Props = {
  choice: TransportChoice;
  status: GraphStatus;
  compact?: boolean;
  labelConfirm?: boolean;
  onDecision: (choice: TransportChoice, decision: TransportDecision) => void;
};

export function DecisionActions({ choice, status, compact = false, labelConfirm = false, onDecision }: Props) {
  return <Actions onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <Action type="button" $active={status === 'selected'} aria-label={status === 'selected' ? 'Снять подтверждение' : 'Подтвердить вариант'} title={status === 'selected' ? 'Снять подтверждение' : 'Подтвердить вариант'} aria-pressed={status === 'selected'} disabled={status === 'unavailable'} onClick={event => {
      event.stopPropagation(); onDecision(choice, status === 'selected' ? 'reset' : 'confirm');
    }}><Check size={14} />{(!compact || labelConfirm) && (status === 'selected' ? 'Подтверждено' : 'Подтвердить')}</Action>
    <Action type="button" $reject aria-label={status === 'rejected' ? 'Вернуть вариант' : 'Отклонить вариант'} title={status === 'rejected' ? 'Вернуть вариант' : 'Отклонить вариант'} aria-pressed={status === 'rejected'} onClick={event => {
      event.stopPropagation(); onDecision(choice, status === 'rejected' ? 'reset' : 'reject');
    }}>{status === 'rejected' ? <RotateCcw size={14} /> : <X size={14} />}{!compact && (status === 'rejected' ? 'Вернуть' : 'Отклонить')}</Action>
  </Actions>;
}

const Actions = styled.div`
  display: flex; flex-wrap: wrap; gap: 5px;
`;
const Action = styled.button<{ $active?: boolean; $reject?: boolean }>`
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-width: 30px; min-height: 30px; padding: 5px 7px;
  border: 1px solid ${p => p.$reject ? '#ead1d1' : '#b8dfcd'}; border-radius: 7px;
  color: ${p => p.$reject ? '#9f4c4c' : '#078456'};
  background: ${p => p.$active ? '#e7f8ef' : '#fff'};
  font: inherit; font-size: 10px; font-weight: 700; cursor: pointer;
  &:hover { background: ${p => p.$reject ? '#fff0f0' : '#e7f8ef'}; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .45; cursor: default; }
`;
