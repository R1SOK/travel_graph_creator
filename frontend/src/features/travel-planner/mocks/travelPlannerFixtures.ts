import type { RouteScenarioId } from '@/domain/travel-graph/types';

export type RouteScenario = {
  id: RouteScenarioId;
  label: string;
  priceFrom: number;
  description: string;
  days: string;
};

export type Fare = {
  id: string;
  name: string;
  price: number;
  baggage: string;
  refundable: boolean;
};

export type TransportOffer = {
  carrier: string;
  departure: string;
  destination: 'bangkok' | 'phuket';
  duration: string;
  fareIds: string[];
  id: string;
  label: string;
  price: number;
  transfer: string;
};

export type HotelRate = {
  breakfastIncluded: boolean;
  freeCancellation: boolean;
  id: string;
  label: string;
  price: number;
};

export type Hotel = {
  id: string;
  location: string;
  name: string;
  pricePerNight: number;
  rateIds: string[];
  rating: number;
};

export const routeScenarios: RouteScenario[] = [
  { id: 'bangkok-phuket', label: 'Бангкок + Пхукет', description: '2–3 ночи в городе и 5–7 ночей у моря', days: '7–9 дней', priceFrom: 73830 },
  { id: 'phuket-only', label: 'Только Пхукет', description: 'Больше моря, пляжей и островов', days: '5–7 дней', priceFrom: 47170 },
];

export const fares: Fare[] = [
  { id: 'fare-basic', name: 'Эконом Базовый', price: 46660, baggage: 'Ручная кладь 10 кг', refundable: false },
  { id: 'fare-optimum', name: 'Эконом Оптимум', price: 56289, baggage: 'Багаж 23 кг + ручная кладь', refundable: true },
  { id: 'fare-maximum', name: 'Эконом Максимум', price: 75303, baggage: '2 места багажа по 23 кг', refundable: true },
];

export const transportOffers: TransportOffer[] = [
  { id: 'flight-svo-evening', label: 'Самара → Бангкок', carrier: 'Аэрофлот', departure: '3 сентября · 18:40', destination: 'bangkok', duration: '11 ч 10 мин', transfer: 'Пересадка в SVO · 2 ч 55 мин', price: 46660, fareIds: ['fare-basic', 'fare-optimum', 'fare-maximum'] },
  { id: 'flight-svo-afternoon', label: 'Самара → Бангкок', carrier: 'Аэрофлот', departure: '3 сентября · 17:35', destination: 'bangkok', duration: '11 ч 20 мин', transfer: 'Пересадка в SVO · 3 ч 50 мин', price: 46660, fareIds: ['fare-basic', 'fare-optimum'] },
  { id: 'flight-hkt', label: 'Самара → Пхукет', carrier: 'Аэрофлот', departure: '3 сентября · 13:55', destination: 'phuket', duration: '11 ч 35 мин', transfer: 'Пересадка в SVO · 4 ч 25 мин', price: 47867, fareIds: ['fare-basic', 'fare-optimum'] },
];

export const hotelRates: HotelRate[] = [
  { id: 'nai-harn-basic', label: 'Стандарт · без завтрака', price: 2950, breakfastIncluded: false, freeCancellation: true },
  { id: 'nai-harn-breakfast', label: 'Стандарт · с завтраком', price: 3640, breakfastIncluded: true, freeCancellation: true },
  { id: 'novotel-basic', label: 'Superior · без завтрака', price: 3250, breakfastIncluded: false, freeCancellation: false },
];

export const hotels: Hotel[] = [
  { id: 'nai-harn', name: 'Nai Harn Resort', rating: 8.7, location: 'Пхукет · рядом с пляжем', pricePerNight: 2950, rateIds: ['nai-harn-basic', 'nai-harn-breakfast'] },
  { id: 'novotel', name: 'Novotel Phuket', rating: 8.4, location: 'Пхукет · Kata Beach', pricePerNight: 3250, rateIds: ['novotel-basic'] },
];

export const formatPrice = (amount: number) => `${new Intl.NumberFormat('ru-RU').format(amount)} ₽`;
