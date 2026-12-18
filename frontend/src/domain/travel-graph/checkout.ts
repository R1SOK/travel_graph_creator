import type { BackendCityNode, BackendHotelNode, BackendTransportOption, BackendTravelGraph, Booking, Money } from './backendGraph';
import { activeRoute } from './tripProgress';

export type CheckoutItem = {
  id: string;
  version: string;
  type: 'transport' | 'hotel';
  target: string;
  title: string;
  date?: string | null;
  mode?: string;
  option?: BackendTransportOption;
  hotel?: BackendHotelNode;
  selected: boolean;
  problem?: string;
  price?: Money;
  counted: boolean;
  ref?: Record<string, unknown> | null;
  booking?: Booking;
  separate?: boolean;
};

export function tutuUrl(value?: string | null) {
  if (typeof value !== 'string' || /[\s\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        (url.hostname === 'tutu.ru' || url.hostname.endsWith('.tutu.ru'))) return value;
  } catch { return; }
}

function knownPrice(price?: Money | null) {
  // Legacy graphs used 0 for missing prices.
  return price && price.amount > 0 && Number.isFinite(price.amount) && /^[A-Z]{3}$/.test(price.currency) ? price : undefined;
}

export function checkoutItems(graph: BackendTravelGraph): CheckoutItem[] {
  const { stages, cityIds, pending } = activeRoute(graph);
  if (pending) return [];
  const cities = graph.nodes.filter((n): n is BackendCityNode => n.type === 'city' && cityIds.has(n.id));
  const city = (id: string) => cities.find(c => c.id === id);
  const party = graph.tripContext;
  const guests = [party?.adults, party?.children, party?.infants, party?.childrenAges];
  const items: CheckoutItem[] = [];
  const added = new Set<string>();
  function addStay(c?: BackendCityNode) {
    if (!c || added.has(c.id)) return;
    added.add(c.id);
    const choice = graph.selections.hotels.find(h => h.cityNodeId === c.id);
    const visit = c.visit;
    const hotels = graph.nodes.filter((h): h is BackendHotelNode => h.type === 'hotel' && h.parentCityId === c.id);
    const intent = c.extensions?.hotelSearchIntent as { enabled?: boolean } | undefined;
    if (!choice && !hotels.length && !intent?.enabled && !(visit?.nights && visit.nights > 0)) return;
    const hotel = hotels.find(h => h.id === choice?.hotelNodeId);
    const stay = hotel?.stay;
    const rate = hotel?.summary.bestOffer;
    const mismatch = stay && ((visit?.arriveOn && stay.checkIn !== visit.arriveOn) ||
      (visit?.departOn && stay.checkOut !== visit.departOn) ||
      (party?.adults && stay.adults !== party.adults) ||
      (party?.children != null && party.children !== (stay.childrenAges?.length ?? 0)) ||
      (party?.childrenAges && JSON.stringify(party.childrenAges) !== JSON.stringify(stay.childrenAges ?? [])));
    const problem = !hotel ? (choice ? 'Выбранный отель больше недоступен' : 'Проживание пока не выбрано')
      : mismatch ? 'Изменились даты или состав гостей. Обновите поиск отелей.' : undefined;
    const price = !problem ? knownPrice(rate?.price ?? rate?.total) : undefined;
    items.push({
      id: 'hotel:' + c.id, type: 'hotel', target: c.id, title: hotel?.name ?? 'Проживание · ' + c.name,
      selected: !!choice, date: stay?.checkIn ?? visit?.arriveOn, hotel, problem, price,
      counted: price?.basis === 'stay_total',
      version: JSON.stringify([choice?.hotelNodeId, hotel?.providerRefs?.tutuOfferId, stay?.checkIn ?? visit?.arriveOn, stay?.checkOut ?? visit?.departOn, stay?.adults, stay?.childrenAges, rate?.roomName, rate?.mealName, price?.amount, price?.currency, guests]),
      booking: hotel?.booking, ref: !problem ? hotel?.providerRefs?.checkoutRef : undefined,
    });
  }

  for (const stage of stages) {
    addStay(city(stage.fromCityNodeId));
    const choice = graph.selections.transport.find(t => t.stageId === stage.id);
    const edge = graph.edges.find(e => e.id === choice?.edgeId && e.stageId === stage.id &&
      e.fromNodeId === stage.fromCityNodeId && e.toNodeId === stage.toCityNodeId);
    const option = edge?.options.find(o => o.id === choice?.optionId);
    const synthetic = option?.extensions?.synthetic === true;
    const context = edge?.searchContext;
    const mismatch = context && ((context.departureDate && stage.departureDate && context.departureDate !== stage.departureDate) ||
      (['adults', 'children', 'infants'] as const).some(k => context[k] != null && party?.[k] != null && context[k] !== party[k]));
    const problem = !choice ? (stage.required === false ? 'Необязательный этап' : 'Билет ещё не выбран')
      : synthetic ? 'Демо-билет. Доступен только для планирования.'
      : !option || edge?.availability === 'unavailable' || option.bookability === 'not_bookable'
        ? 'Выбранный билет больше недоступен' : mismatch ? 'Изменились параметры поездки. Выберите билет заново.' : undefined;
    let price = !problem || (synthetic && !mismatch) ? knownPrice(option?.price) : undefined;
    if (price && !synthetic && (edge?.mode === 'railway' || edge?.mode === 'etrain')) price = { ...price, basis: 'per_person' };
    const people = (party?.adults ?? 1) + (party?.children ?? 0) + (party?.infants ?? 0);
    const partyPrice = !problem && edge?.mode === 'railway' && !party?.infants && context?.adults != null &&
      context.adults + (context.children ?? 0) === people ? knownPrice(option?.extensions?.partyPriceFrom) : undefined;
    if (partyPrice && people > 1) price = partyPrice;
    const from = city(stage.fromCityNodeId)?.name;
    const to = city(stage.toCityNodeId)?.name;
    items.push({
      id: 'transport:' + stage.id, type: 'transport', target: stage.id, option, mode: edge?.mode,
      title: from && to ? from + ' → ' + to : stage.label || 'Этап поездки',
      date: stage.departureDate, selected: !!choice, problem, price,
      counted: !synthetic && ((!!partyPrice && people > 1) || (price?.basis === 'search_total' && !(edge?.mode === 'bus' && party?.infants)) ||
        (price?.basis === 'per_person' && people === 1)),
      version: JSON.stringify([choice?.edgeId, choice?.optionId, option?.providerOfferId, option?.departureAt, option?.arrivalAt, price?.amount, price?.currency, guests]),
      booking: option?.booking, ref: !problem ? option?.providerRefs?.checkoutRef : undefined,
      separate: option?.extensions?.selfTransfer || option?.bookability === 'separate_checkouts' || option?.booking?.kind === 'separate_orders',
    });
    addStay(city(stage.toCityNodeId));
  }
  cities.forEach(addStay);
  return items;
}

export function totals(items: CheckoutItem[]) {
  const sums = new Map<string, number>();
  const minimum = new Set<string>();
  for (const { counted, price } of items) {
    if (!counted || !price) continue;
    if (price.basis === 'from') minimum.add(price.currency);
    sums.set(price.currency, (sums.get(price.currency) ?? 0) + Math.round(price.amount * 100));
  }
  return Array.from(sums, ([currency, cents]) => ({ currency, amount: cents / 100, basis: minimum.has(currency) ? 'from' as const : undefined }));
}

export type ResolvedBooking = Booking & { parts?: { label: string; url: string }[] };
export type Destination = 'search' | 'hotel' | 'schedule' | 'seats' | 'offer';
export type CheckoutLink = { url: string; label: string; destination: Destination };

export function checkoutLinks(item: CheckoutItem, result?: ResolvedBooking): CheckoutLink[] {
  if (item.problem) return [];
  const booking = result ?? item.booking;
  if (result?.parts?.length && result.parts.every(part => tutuUrl(part.url))) {
    return result.parts.map((part, i) => ({ url: part.url, label: part.label || 'Билет ' + (i + 1), destination: 'offer' }));
  }
  if (result && !tutuUrl(result.primaryUrl) && !tutuUrl(result.fallbackUrl)) return checkoutLinks(item);
  const primary = tutuUrl(booking?.primaryUrl);
  const fallback = tutuUrl(booking?.fallbackUrl) ?? tutuUrl(item.booking?.fallbackUrl);
  const url = primary ?? fallback;
  if (!url) return [];
  if (item.type === 'hotel') return [{ url, label: 'Открыть отель на Туту', destination: 'hotel' }];
  if (item.mode === 'etrain') return [{ url, label: 'Расписание на Туту', destination: 'schedule' }];
  if (!primary || booking?.kind === 'search_redirect' || (!result && item.option?.bookability === 'search_only') ||
      item.separate || !['order_url','seats_url','deeplink','checkout_deeplink'].includes(booking?.kind ?? '')) {
    return [{ url: fallback ?? url, label: 'Найти билет на Туту', destination: 'search' }];
  }
  if (booking?.kind === 'seats_url' || (booking?.kind !== 'checkout_deeplink' && ['railway', 'bus'].includes(item.mode ?? ''))) {
    return [{ url, label: 'Выбрать места на Туту', destination: 'seats' }];
  }
  return [{ url, label: 'Оформить на Туту', destination: 'offer' }];
}
