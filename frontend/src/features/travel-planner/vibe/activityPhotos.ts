import type { Activity } from '@/domain/travel-graph/vibe';
import photos from './photos.json';

export type Photo = typeof photos.coffee & { selectedByVision?: boolean };

// Prefer the activity over the venue when a new recommendation has no exact match.
const themes: [RegExp, string, keyof typeof photos][] = [
  [/морожен/, 'icecream', 'coffee'],
  [/круассан|пекар|выпеч/, 'bakery', 'coffee'],
  [/кофе|капучино|латте/, 'coffee', 'coffee'],
  [/чаепит|(?:^|\s)ча[йя](?:\s|$)/, 'tea', 'coffee'],
  [/завтрак|бранч/, 'breakfast', 'food'],
  [/пицц/, 'pizza', 'food'],
  [/суши|роллы/, 'sushi', 'food'],
  [/паст[ауые]|спагетти/, 'pasta', 'food'],
  [/кондитер|пирожн/, 'pastry', 'coffee'],
  [/десерт|сладост|пахлав/, 'dessert', 'coffee'],
  [/виноград/, 'vineyard', 'food'],
  [/(?:^|\s)вин[оа]|винн/, 'wine', 'food'],
  [/стритфуд|уличн.+ед/, 'street-food', 'food'],
  [/базар|специ[ия]/, 'bazaar', 'food'],
  [/рынок|рынк/, 'market', 'food'],
  [/кафе|бистро/, 'cafe', 'coffee'],
  [/кухн|поесть|ужин|обед|попробовать|ресторан/, 'food', 'food'],
  [/воздушн.+шар/, 'balloon', 'sunrise'],
  [/колес.+обозрен/, 'wheel', 'town'],
  [/аквапарк/, 'waterpark', 'beach'],
  [/зоопарк|сафари/, 'zoo', 'hike'],
  [/велос|велопр/, 'bike', 'bike'],
  [/лыж|сноуборд/, 'ski', 'hike'],
  [/байдар|каяк|каякин|сапборд/, 'kayak', 'boat'],
  [/серф/, 'surf', 'beach'],
  [/сноркл|сноркел/, 'snorkel', 'beach'],
  [/дайв|акваланг/, 'diving', 'beach'],
  [/риф|коралл/, 'reef', 'beach'],
  [/яхт|парус/, 'sailing', 'boat'],
  [/катер|теплоход|лодк|паром|круиз/, 'boat', 'boat'],
  [/водопад/, 'waterfall', 'hike'],
  [/пляж|купат|поплав|мор[ея]|побереж/, 'beach', 'beach'],
  [/хамм?ам|бан[ияю]|термальн|спа[- ]/, 'spa', 'beach'],
  [/рассвет|восход/, 'sunrise', 'sunrise'],
  [/поход|троп[аеуы]|хайкинг|треккинг|(?:^|\s)гор[ауы]|вершин/, 'hike', 'hike'],
  [/парк|(?:^|\s)сад|зелени|сквер|пикник|лесу/, 'park', 'hike'],
  [/галере|картин|выстав/, 'gallery', 'museum'],
  [/музе/, 'museum', 'museum'],
  [/театр|опер[аыу]|балет/, 'theatre', 'theatre'],
  [/концерт|фестивал|музык/, 'concert', 'theatre'],
  [/мечет/, 'mosque', 'town'],
  [/собор|церк|храм/, 'church', 'town'],
  [/замок|крепост|кремл/, 'castle', 'town'],
  [/трамва/, 'tram', 'town'],
  [/ночн|вечерн.+рын/, 'night', 'town'],
  [/экскурс|гидом/, 'tour', 'town'],
];

export function photoOptions(activity: Activity) {
  for (const text of [activity.title, activity.place]) {
    const normal = text.toLowerCase().replace(/ё/g, 'е');
    const match = themes.find(([pattern]) => pattern.test(normal));
    if (match) return { theme: match[1], fallback: photos[match[2]] };
  }
  return { theme: 'town', fallback: photos.town };
}
