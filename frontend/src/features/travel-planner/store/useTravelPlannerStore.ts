import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { RouteScenarioId, TravelGraphPatch, TravelSelections } from '@/domain/travel-graph/types';

type TravelPlannerState = {
  drawerNodeId?: string;
  hotelBudgetMax?: number;
  nodePositions: Record<string, { x: number; y: number }>;
  selections: TravelSelections;
  toast?: { id: number; message: string };
  applyGraphPatch: (patch: TravelGraphPatch) => void;
  closeDrawer: () => void;
  openDrawer: (nodeId: string) => void;
  addHotel: (hotelId: string, rateId: string) => void;
  addRoute: (routeId: RouteScenarioId) => void;
  addTransport: (transportOfferId: string, fareId: string) => void;
  removeHotel: () => void;
  removeRoute: () => void;
  removeTransport: () => void;
  setNodePosition: (nodeId: string, position: { x: number; y: number }) => void;
  clearToast: () => void;
};

export const useTravelPlannerStore = create<TravelPlannerState>()(
  persist(
    set => ({
      drawerNodeId: undefined,
      nodePositions: {},
      selections: {},
      applyGraphPatch: patch => set(state => ({
        hotelBudgetMax: patch.hotelBudgetMax ?? state.hotelBudgetMax,
        selections: { ...state.selections, routeId: patch.selectedRoute ?? state.selections.routeId },
        toast: patch.selectedRoute ? { id: Date.now(), message: 'Граф обновлён: добавлено продолжение поездки' } : undefined,
      })),
      clearToast: () => set({ toast: undefined }),
      closeDrawer: () => set({ drawerNodeId: undefined }),
      openDrawer: nodeId => set({ drawerNodeId: nodeId }),
      addHotel: (hotelId, rateId) => set(state => ({ selections: { ...state.selections, hotelId, rateId }, toast: { id: Date.now(), message: 'Проживание добавлено в маршрут' } })),
      addRoute: routeId => set(state => ({ selections: { ...state.selections, routeId }, toast: { id: Date.now(), message: 'Продолжение добавлено в маршрут' } })),
      addTransport: (transportOfferId, fareId) => set(state => ({ selections: { ...state.selections, fareId, transportOfferId }, toast: { id: Date.now(), message: 'Перелёт добавлен в маршрут' } })),
      removeHotel: () => set(state => ({ selections: { ...state.selections, hotelId: undefined, rateId: undefined }, toast: { id: Date.now(), message: 'Проживание убрано из маршрута' } })),
      removeRoute: () => set(state => ({ selections: { ...state.selections, hotelId: undefined, rateId: undefined, routeId: undefined }, toast: { id: Date.now(), message: 'Продолжение убрано из маршрута' } })),
      removeTransport: () => set(state => ({ selections: { ...state.selections, fareId: undefined, hotelId: undefined, rateId: undefined, routeId: undefined, transportOfferId: undefined }, toast: { id: Date.now(), message: 'Перелёт убран из маршрута' } })),
      setNodePosition: (nodeId, position) => set(state => ({ nodePositions: { ...state.nodePositions, [nodeId]: position } })),
    }),
    { name: 'tutu-travel-graph-ui-v2' },
  ),
);
