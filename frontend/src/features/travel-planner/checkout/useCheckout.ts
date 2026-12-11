import { useQueries } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '@/shared/api/client';
import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { checkoutItems, checkoutLinks, tutuUrl, type CheckoutItem, type CheckoutLink, type ResolvedBooking } from '@/domain/travel-graph/checkout';

type Progress = { version: string; visited?: string[]; marked?: boolean; skipped?: boolean; updated: number };
type Saved = Record<string, Progress>;
export const checkoutKey = (chat: string) => 'travel-checkout-v1:' + chat;

function read(key: string): Saved {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch { return {}; }
}

function track(event: string, values: Record<string, string | number> = {}) {
  void apiClient.post('/v1/travel/checkout-events', { event, ...values }).catch(() => {});
}

export function useCheckout(graph: BackendTravelGraph, chat: string) {
  const key = checkoutKey(chat);
  const items = useMemo(() => checkoutItems(graph), [graph]);
  const [saved, setSaved] = useState(() => read(key));
  const [storageError, setStorageError] = useState(false);
  const redirect = useRef<CheckoutItem['type']>();
  const opened = useRef(false);
  const ready = useRef(false);
  const results = useQueries({ queries: items.map(item => ({
    queryKey: ['checkout-link', key, item.id, item.ref],
    enabled: !!item.ref,
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data } = await apiClient.post<ResolvedBooking>('/v1/travel/checkout-link', { checkout_ref: item.ref }, { signal, timeout: 12000 });
      if (!data || (!tutuUrl(data.primaryUrl) && !data.parts?.length)) throw new Error('Ссылка недоступна');
      return data;
    },
  })) });

  const rows = items.map((item, index) => {
    const result = results[index];
    const state = saved[item.id]?.version === item.version ? saved[item.id] : undefined;
    const links = checkoutLinks(item, result.data);
    const fallback = tutuUrl(result.data?.fallbackUrl) ?? tutuUrl(item.booking?.fallbackUrl);
    const search = item.type === 'transport' && fallback && links.length && !links.some(link => link.url === fallback) ? fallback : undefined;
    const visited = Array.isArray(state?.visited) ? state.visited : [];
    const next = links.findIndex((link, i) => !visited.includes(link.destination + i));
    return { item, links, search, visited, next, marked: state?.marked, skipped: state?.skipped,
      loading: result.isLoading, error: result.isError, retry: result.refetch, note: result.data?.note };
  });

  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      track('open', { selected: items.filter(i => i.selected).length });
    }
    if (!ready.current && !rows.some(row => row.loading)) {
      ready.current = true;
      const selected = rows.filter(row => row.item.selected);
      const unavailable = selected.filter(row => !row.links.length).length;
      const search_only = selected.filter(row => ['schedule','search'].includes(row.links[0]?.destination)).length;
      track('ready', { direct: selected.length - unavailable - search_only, search_only, unavailable });
    }
  }, [items, rows]);

  useEffect(() => {
    const onReturn = () => {
      if (redirect.current && document.visibilityState === 'visible') {
        track('return', { product: redirect.current });
        redirect.current = undefined;
      }
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, []);

  function update(item: CheckoutItem, patch: Partial<Progress>) {
    const prior = saved[item.id]?.version === item.version ? saved[item.id] : {};
    const data = { ...saved, [item.id]: { ...prior, ...patch, version: item.version, updated: Date.now() } };
    setSaved(data);
    try { localStorage.setItem(key, JSON.stringify(data)); setStorageError(false); }
    catch { setStorageError(true); }
  }

  return {
    rows, storageError,
    visit(row: typeof rows[number], link: CheckoutLink) {
      redirect.current = row.item.type;
      track('redirect', { product: row.item.type, destination: link.destination });
      const index = row.links.indexOf(link);
      const visited = new Set(row.visited);
      // A separate search fallback does not complete a direct ticket step.
      visited.add(link.destination + index);
      update(row.item, { visited: [...visited] });
    },
    mark(item: CheckoutItem, marked: boolean) {
      track(marked ? 'mark' : 'unmark', { product: item.type });
      update(item, { marked });
    },
    skip(item: CheckoutItem, skipped: boolean) {
      track(skipped ? 'skip' : 'edit', { product: item.type });
      update(item, { skipped });
    },
    edit(item: CheckoutItem) { track('edit', { product: item.type }); },
  };
}
