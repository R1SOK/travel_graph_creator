import { CheckCircle2 } from 'lucide-react';
import { useEffect } from 'react';
import styled from 'styled-components';

import { useTravelPlannerStore } from '@/features/travel-planner/store/useTravelPlannerStore';

export function TravelToast() {
  const clearToast = useTravelPlannerStore(state => state.clearToast);
  const toast = useTravelPlannerStore(state => state.toast);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(clearToast, 3200);
    return () => window.clearTimeout(timeout);
  }, [clearToast, toast]);

  return <Toast $visible={Boolean(toast)} role="status">
    <CheckCircle2 size={17} />
    <span>{toast?.message}</span>
  </Toast>;
}

const Toast = styled.div<{ $visible: boolean }>`
  position: absolute;
  z-index: 30;
  top: 106px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 340px;
  padding: 10px 13px;
  border: 1px solid #a7e3c5;
  border-radius: 11px;
  color: #08754f;
  background: rgba(243, 255, 249, .97);
  box-shadow: 0 10px 28px rgba(21, 77, 54, .16);
  font-size: 12px;
  font-weight: 700;
  opacity: ${props => props.$visible ? 1 : 0};
  transform: translate(-50%, ${props => props.$visible ? '0' : '-10px'});
  pointer-events: none;
  transition: 180ms ease;
`;
