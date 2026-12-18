import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { withIdea } from '@/domain/travel-graph/vibe';
import { examples, type ExampleTripIdea } from './examples';
import { themeForExample } from './themes';

// The planner consumes the same draft for follow-up messages and provider searches.
// Only the itinerary is prepared here: live availability and prices are never fabricated.
function prepareTrip(idea: ExampleTripIdea): BackendTravelGraph {
  const origin = { id: 'city_0', name: 'Москва', country: 'Россия', nights: 0 };
  const cities = [origin, ...idea.stops.map((stop, index) => ({ ...stop, id: `city_${index + 1}` }))];
  const hotelIntent = (enabled: boolean) => ({
    enabled, desiredOptions: enabled ? 3 : 0, pricePerNightMax: null, stars: [], minRating: null,
    breakfastIncluded: null, freeCancellation: null, hotelTypes: [], hotelAmenities: [], roomAmenities: [],
    selectionStrategy: 'balanced', notes: '',
  });
  const draftNodes = cities.map((city, index) => {
    const notes = index ? idea.activities.filter((item) => item.city === city.name).map((item) => item.title).join('; ') : '';
    return {
      id: city.id, type: 'city', name: city.name, country: city.country,
      role: index === 0 ? 'origin' : 'destination', required: true,
      visitIntent: { arriveOn: null, departOn: null, nights: city.nights, purpose: index === 0 ? 'start' : 'stay', notes },
      hotelSearchIntent: hotelIntent(index !== 0),
    };
  });
  // For a multi-stop route, return through the first hub before heading home.
  const legs = idea.stops.length > 1 ? [...cities, cities[1], origin] : [...cities, origin];
  const draftStages = legs.slice(0, -1).map((from, index) => {
    const to = legs[index + 1];
    const mode = index === 0 || index === legs.length - 2
      ? idea.arrivalMode
      : (idea.betweenModes?.[Math.min(index - 1, idea.stops.length - 2)] ?? 'car');
    return {
      id: `stage_${index + 1}`, fromCityNodeId: from.id, toCityNodeId: to.id, orderHint: index,
      departureDate: null, label: `${from.name} — ${to.name}`, required: true,
      transportIntents: [{
        id: `intent_${index + 1}`, mode, enabled: true, desiredOptions: 3, optimizeFor: 'balanced', directOnly: null,
        priceMax: null, originPointHint: null, destinationPointHint: null, carrierHints: [], serviceClassHint: null, notes: '',
      }],
    };
  });
  const tripIntent = {
    title: idea.cities.join(' → '), tripType: idea.stops.length > 1 ? 'multi_city' : 'round_trip',
    optimizationGoal: 'balanced', startDate: null, endDate: null, dateFlexibilityDays: 0,
    currency: 'RUB', budgetTotalMax: null, notes: idea.scene,
  };
  const travellers = { adults: 1, children: 0, infants: 0, childrenAges: [] };
  const planningDraft = {
    schemaVersion: 'draft-1.0.0', tripIntent, travellers, nodes: draftNodes, stages: draftStages,
    routeChoiceGroups: [], assumptions: ['Город отправления — Москва', 'Один взрослый путешественник'],
    unresolved: [{ code: 'missing_start_date', message: 'Укажите даты поездки для поиска билетов и отелей', blocking: true }],
  };
  const meta = { providers: [], warnings: [] };
  const graph: BackendTravelGraph = {
    schemaVersion: '1.0.0', graphId: `example_${idea.id}`, locale: 'ru-RU', currency: 'RUB', tripContext: travellers,
    nodes: draftNodes.map((city) => ({
      id: city.id, type: 'city', name: city.name, country: city.country,
      visit: { arriveOn: null, departOn: null, nights: city.visitIntent.nights },
      extensions: {
        role: city.role as 'origin' | 'destination', required: true, purpose: city.visitIntent.purpose,
        notes: city.visitIntent.notes, hotelSearchIntent: city.hotelSearchIntent,
      },
    })),
    stages: draftStages.map((stage) => ({
      id: stage.id, fromCityNodeId: stage.fromCityNodeId, toCityNodeId: stage.toCityNodeId, order: stage.orderHint,
      departureDate: null, label: stage.label, required: true, extensions: { transportIntents: stage.transportIntents },
    })),
    edges: [], selections: { transport: [], hotels: [] }, meta,
    extensions: { tripIntent, planningDraft, assumptions: planningDraft.assumptions, colorTheme: themeForExample(idea.id) },
  };
  return withIdea(graph, idea);
}

// Construct all routes once, before a visitor chooses a card.
const prepared = new Map(examples.map((idea) => [idea.id, prepareTrip(idea)]));

export function preparedTrip(idea: ExampleTripIdea): BackendTravelGraph {
  const graph = prepared.get(idea.id);
  if (!graph) throw new Error(`Unknown prepared trip: ${idea.id}`);
  const copy = structuredClone(graph);
  copy.graphId = `example_${idea.id}_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
  copy.generatedAt = new Date().toISOString();
  return copy;
}

export function preparedTripMessage(idea: ExampleTripIdea): string {
  const nights = idea.stops.map((stop) => `${stop.name} — ${stop.nights} ноч.`).join(' · ');
  const activities = idea.activities.map((item) => `- **${item.place}:** ${item.title.toLocaleLowerCase('ru-RU')}.`).join('\n');
  return [
    `Маршрут «${idea.title}» готов. ${idea.scene}`,
    `Предлагаю такой ритм: ${nights}. По умолчанию — поездка из Москвы для одного взрослого с возвращением в Москву.`,
    `Что можно сделать по пути\n${activities}`,
    ...(idea.betweenModes?.includes('car') ? ['Переезд на автомобиле или трансфере нужно организовать самостоятельно: поиск машин в приложении пока недоступен.'] : []),
    'Город выезда, продолжительность и состав путешественников можно изменить. Напишите даты поездки, чтобы найти билеты и жильё.',
  ].join('\n\n');
}
