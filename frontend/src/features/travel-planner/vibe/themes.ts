import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import { examples } from './examples';

export const themeNames = { sea: 'Море и солнце', sunset: 'Закат', snow: 'Снежный маршрут', forest: 'Лесной маршрут', citrus: 'Цитрусовый маршрут' } as const;
export type TravelTheme = keyof typeof themeNames;
const exampleThemes: Record<string, TravelTheme> = {
  antalya: 'sea', istanbul: 'sunset', kazan: 'citrus', petersburg: 'snow', baltic: 'sea',
  volga: 'citrus', sochi: 'sea', kislovodsk: 'forest', derbent: 'sunset', yerevan: 'citrus',
  tbilisi: 'sunset', baku: 'sunset', samarkand: 'citrus', dubai: 'citrus', altai: 'forest',
  karelia: 'forest', vladivostok: 'sea', teriberka: 'snow', baikal: 'snow', almaty: 'snow',
};
export const themeForExample = (id: string): TravelTheme => exampleThemes[id] ?? 'sea';
export function themeForGraph(graph?: BackendTravelGraph): TravelTheme {
  const saved = graph?.extensions?.colorTheme;
  if (typeof saved === 'string' && Object.prototype.hasOwnProperty.call(themeNames, saved)) return saved as TravelTheme;
  const idea = graph?.extensions?.vibeGuide?.idea;
  const example = idea && examples.find(item => item.title === idea.title && item.cities.join('|') === idea.cities.join('|'));
  return example ? themeForExample(example.id) : 'sea';
}
