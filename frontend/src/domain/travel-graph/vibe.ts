import { orderedStages } from './tripProgress';
import type { BackendTransportOption, BackendTravelGraph, TripVibe, VibeContent } from './backendGraph';

export function setTripVibe(graph: BackendTravelGraph, vibe: TripVibe): BackendTravelGraph {
  const { status, sourceText, ...content } = vibe;
  const draft = graph.extensions?.planningDraft;
  const planningDraft =
    draft && typeof draft === 'object' && !Array.isArray(draft) ? (draft as Record<string, unknown>) : undefined;
  const trip = planningDraft?.tripIntent;
  const tripIntent =
    trip && typeof trip === 'object' && !Array.isArray(trip)
      ? { ...(trip as Record<string, unknown>), vibe: content }
      : undefined;
  return {
    ...graph,
    extensions: {
      ...graph.extensions,
      vibe: { ...content, status, sourceText },
      ...(tripIntent && planningDraft ? { planningDraft: { ...planningDraft, tripIntent } } : {}),
      ...(graph.extensions?.tripIntent ? { tripIntent: { ...graph.extensions.tripIntent, vibe: content } } : {}),
    },
  };
}

export function editTripVibe(graph: BackendTravelGraph, content: VibeContent): BackendTravelGraph {
  return setTripVibe(graph, {
    ...content,
    status: 'confirmed',
    sourceText: graph.extensions?.vibe?.sourceText || content.summary,
  });
}

export type Activity = { city: string; place: string; title: string; reason: string };
export type TripIdea = {
  title: string;
  cities: string[];
  pace: 'slow' | 'mixed' | 'active';
  landscape: 'sea' | 'city' | 'mountains' | 'nature' | 'train';
  scene: string;
  tradeoff: string;
  activities: Activity[];
};
export type VibeGuide = {
  idea?: TripIdea;
  moodKey?: string;
  saved?: Activity[];
};

export const paceLabel = { slow: 'Без спешки', mixed: 'В своём ритме', active: 'Насыщенно' };

export function ideaPrompt(idea: TripIdea, wishes: string) {
  return [
    wishes.trim(),
    'Выбираю «' + idea.title + '». Мой маршрут — ' + idea.cities.join(' → ') + '.',
    'Собери поездку. Вайб — ' + paceLabel[idea.pace].toLowerCase() + '. ' + idea.scene,
    'Хочу ' + idea.activities.map((a) => a.title.charAt(0).toLowerCase() + a.title.slice(1)).join(', ') + '.',
  ]
    .filter(Boolean)
    .join('\n');
}

function moodKey(vibe?: TripVibe) {
  return JSON.stringify([vibe?.summary, vibe?.stated, vibe?.avoid]);
}

const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/анталья/g, 'анталия');

export function destinations(graph: BackendTravelGraph) {
  const cities = graph.nodes.filter((node) => node.type === 'city');
  const originId = orderedStages(graph)[0]?.fromCityNodeId;
  const start =
    cities.find((node) => node.extensions?.role === 'origin') ?? cities.find((node) => node.id === originId);
  const names = new Set<string>();
  return cities.filter((city) => {
    const name = normalize(city.name);
    if (!name || names.has(name) || (start && name === normalize(start.name))) return false;
    names.add(name);
    return true;
  });
}

export function currentIdea(graph: BackendTravelGraph) {
  const guide = graph.extensions?.vibeGuide;
  if (!guide?.idea || guide.moodKey !== moodKey(graph.extensions?.vibe)) return undefined;
  return fitsTrip(graph, guide.idea) ? guide.idea : undefined;
}

export function fitsTrip(graph: BackendTravelGraph, idea: TripIdea) {
  const stops = destinations(graph).map((c) => normalize(c.name));
  return idea.cities.every((city) => stops.includes(normalize(city)));
}

export function withIdea(graph: BackendTravelGraph, idea: TripIdea): BackendTravelGraph {
  const prior = graph.extensions?.vibe;
  const next = setTripVibe(graph, {
    summary: (idea.title + '. ' + idea.scene).slice(0, 400),
    stated: [paceLabel[idea.pace], ...idea.activities.map((a) => a.title)],
    inferred: [],
    avoid: prior?.avoid ?? [],
    status: 'confirmed',
    sourceText: prior?.sourceText || idea.scene,
  });
  const guide = { ...graph.extensions?.vibeGuide, idea, moodKey: moodKey(next.extensions?.vibe) };
  return { ...next, extensions: { ...next.extensions, vibeGuide: guide } };
}

export const activityId = (a: Activity) => normalize(a.city) + '|' + normalize(a.place);
export const inCity = (city: string, a: Activity) => normalize(city) === normalize(a.city);

export function savedActivities(graph: BackendTravelGraph) {
  const cities = destinations(graph);
  return (graph.extensions?.vibeGuide?.saved ?? []).filter((a) => cities.some((c) => inCity(c.name, a)));
}

export function toggleActivity(graph: BackendTravelGraph, activity: Activity): BackendTravelGraph {
  const guide = graph.extensions?.vibeGuide;
  const saved = guide?.saved ?? [];
  const others = saved.filter((a) => activityId(a) !== activityId(activity));
  const next = others.length < saved.length ? others : [...saved, activity];
  return { ...graph, extensions: { ...graph.extensions, vibeGuide: { ...guide, saved: next } } };
}

export function mapLinks(activity: Activity, hotelAddress?: string) {
  const destination = activity.city + ', ' + activity.place;
  const params = new URLSearchParams({ api: '1', destination });
  if (hotelAddress) params.set('origin', activity.city + ', ' + hotelAddress);
  return {
    tours: 'https://yandex.ru/search/?' + new URLSearchParams({ text: 'Экскурсии с гидом ' + destination }),
    map: 'https://yandex.ru/maps/?' + new URLSearchParams({ text: destination }),
    directions: 'https://www.google.com/maps/dir/?' + params,
  };
}

export function vibeContext(graph: BackendTravelGraph | undefined, messages: string[]) {
  const vibe = graph?.extensions?.vibe;
  const intent = graph?.extensions?.tripIntent;
  const dates = [intent?.startDate, intent?.endDate].filter(Boolean).join(' — ');
  const cities = graph
    ? destinations(graph)
        .map((c) => c.name)
        .join(', ')
    : '';
  return [
    cities ? 'Хочу побывать здесь — ' + cities : intent?.title || messages[0]?.slice(0, 500),
    dates,
    (graph?.tripContext?.children || graph?.tripContext?.infants) && 'С детьми',
    (!vibe || !cities) && (cities || intent?.title) && messages[0] !== intent?.title && messages[0]?.slice(0, 500),
    vibe?.summary,
    vibe?.stated?.join(', '),
    vibe?.avoid?.length && 'Избегать — ' + vibe.avoid.join(', '),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
}

// Use only published local times and actual segments. Never infer a direct flight from missing data.
export function vibeFlight(graph: BackendTravelGraph, stageId: string, option: BackendTransportOption) {
  if (!graph.extensions?.vibeGuide?.idea) return;
  if (
    option.bookability === 'not_bookable' ||
    option.bookability === 'separate_checkouts' ||
    option.booking?.kind === 'separate_orders'
  )
    return;
  const idea = currentIdea(graph);
  const city = graph.stages.find((stage) => stage.id === stageId)?.toCityNodeId;
  if (
    !idea ||
    option.extensions?.selfTransfer ||
    option.extensions?.segmentDetailsAvailable === false ||
    !option.departureAt ||
    !option.arrivalAt ||
    option.segments?.length !== 1 ||
    !destinations(graph).some(
      (c) => c.id === city && idea.cities.some((name) => normalize(name) === normalize(c.name)),
    )
  )
    return;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:/.test(option.departureAt) || !/^\d{4}-\d{2}-\d{2}T\d{2}:/.test(option.arrivalAt))
    return;
  const departure = Number(option.departureAt.slice(11, 13));
  const arrival = Number(option.arrivalAt.slice(11, 13));
  if (
    idea.pace === 'slow' &&
    departure >= 9 &&
    departure < 21 &&
    arrival >= 9 &&
    arrival < 22 &&
    option.departureAt.slice(0, 10) === option.arrivalAt.slice(0, 10)
  )
    return 'Без раннего вылета';
  if (idea.pace === 'active' && arrival >= 7 && arrival < 14) return 'День для прогулок';
}
