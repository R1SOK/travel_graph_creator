import { activityId, type Activity } from '@/domain/travel-graph/vibe';
import photos from './photos.json';

type Photo = typeof photos.coffee;
export const catalogue: Record<string, Photo> = photos;

// Prefer the activity over the venue when a new recommendation has no exact match.
const themes: [RegExp, keyof typeof photos][] = [
  [/морожен/, 'icecream'],
  [/круассан|пекар|выпеч/, 'bakery'],
  [/кофе|капучино|латте/, 'coffee'],
  [/чаепит|(?:^|\s)ча[йя](?:\s|$)/, 'tea'],
  [/завтрак|бранч/, 'breakfast'],
  [/пицц/, 'pizza'],
  [/суши|роллы/, 'sushi'],
  [/паст[ауые]|спагетти/, 'pasta'],
  [/кондитер|пирожн/, 'pastry'],
  [/десерт|сладост|пахлав/, 'dessert'],
  [/виноград/, 'vineyard'],
  [/(?:^|\s)вин[оа]|винн/, 'wine'],
  [/стритфуд|уличн.+ед/, 'street-food'],
  [/базар|специ[ия]/, 'bazaar'],
  [/рынок|рынк/, 'market'],
  [/кафе|бистро/, 'cafe'],
  [/кухн|поесть|ужин|обед|попробовать|ресторан/, 'food'],
  [/воздушн.+шар/, 'balloon'],
  [/колес.+обозрен/, 'wheel'],
  [/аквапарк/, 'waterpark'],
  [/зоопарк|сафари/, 'zoo'],
  [/велос|велопр/, 'bike'],
  [/лыж|сноуборд/, 'ski'],
  [/байдар|каяк|каякин|сапборд/, 'kayak'],
  [/серф/, 'surf'],
  [/сноркл|сноркел/, 'snorkel'],
  [/дайв|акваланг/, 'diving'],
  [/риф|коралл/, 'reef'],
  [/яхт|парус/, 'sailing'],
  [/катер|теплоход|лодк|паром|круиз/, 'boat'],
  [/водопад/, 'waterfall'],
  [/пляж|купат|поплав|мор[ея]|побереж/, 'beach'],
  [/хамм?ам|бан[ияю]|термальн|спа[- ]/, 'spa'],
  [/рассвет|восход/, 'sunrise'],
  [/поход|троп[аеуы]|хайкинг|треккинг|(?:^|\s)гор[ауы]|вершин/, 'hike'],
  [/парк|(?:^|\s)сад|зелени|сквер|пикник|лесу/, 'park'],
  [/галере|картин|выстав/, 'gallery'],
  [/музе/, 'museum'],
  [/театр|опер[аыу]|балет/, 'theatre'],
  [/концерт|фестивал|музык/, 'concert'],
  [/мечет/, 'mosque'],
  [/собор|церк|храм/, 'church'],
  [/замок|крепост|кремл/, 'castle'],
  [/трамва/, 'tram'],
  [/ночн|вечерн.+рын/, 'night'],
  [/экскурс|гидом/, 'tour'],
];

export function activityPhoto(activity: Activity): Photo {
  const match = catalogue[activityId(activity)];
  if (match) return match;
  for (const text of [activity.title, activity.place]) {
    const normal = text.toLowerCase().replace(/ё/g, 'е');
    const theme = themes.find(([pattern]) => pattern.test(normal));
    if (theme) return photos[theme[1]];
  }
  return photos.town;
}
