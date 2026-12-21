import { ActivityPhoto } from './ActivityPhoto';
import { TravelIcon, TravelWait } from '@/features/travel-planner/vibe/TravelIcon';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Footprints, MapPin, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import type { BackendTravelGraph } from '@/domain/travel-graph/backendGraph';
import {
  activityId,
  currentIdea,
  destinations,
  fitsTrip,
  inCity,
  mapLinks,
  paceLabel,
  savedActivities,
  type Activity,
  type TripIdea,
} from '@/domain/travel-graph/vibe';
import { apiClient } from '@/shared/api/client';
import { travelImages } from '../chat/travelImages';
import type { OpenVibe } from './VibeStarter';
import { exampleImage, examples } from './examples';
import css from './vibe.module.css';

type Props = {
  options: Parameters<OpenVibe>[0];
  graph?: BackendTravelGraph;
  context: string;
  busy: boolean;
  onClose: () => void;
  onApply: (idea: TripIdea, wishes: string) => void;
  onSave: (activity: Activity) => void;
};

function useIdeas<T>(request?: { wishes: string; city?: string; exclude?: string[] }) {
  return useQuery({
    queryKey: ['vibe', request],
    enabled: !!request,
    // Keep a single cached request when switching tabs or remounting in StrictMode.
    queryFn: async () => (await apiClient.post<T>('/v1/travel/vibe', request, { timeout: 90000 })).data,
    retry: false,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}

function Feedback({ query }: { query: { isFetching: boolean; isError: boolean; refetch: () => unknown } }) {
  if (query.isFetching)
    return (
      <p className={css.notice} role="status">
        <TravelWait label="Подбираем идеи по вашим пожеланиям" />
      </p>
    );
  if (query.isError)
    return (
      <p className={css.notice} role="alert">
        Не удалось подобрать идеи. <button onClick={() => query.refetch()}>Повторить</button>
      </p>
    );
  return null;
}

function Compare({ options, graph, context, onApply, busy }: Props) {
  const initial = (options.wishes?.trim() || (graph ? context : '')).slice(0, 4000);
  const [wishes, setWishes] = useState(initial);
  const [submitted, setSubmitted] = useState(options.example == null ? initial : '');
  const query = useIdeas<{ ideas: TripIdea[] }>(submitted ? { wishes: submitted } : undefined);
  const ideas = submitted ? query.data?.ideas : examples;
  const changed = wishes.trim() !== submitted;
  const locked = !!graph && !!(graph.selections.hotels.length || graph.selections.transport.length);
  const ordered = ideas && [...ideas];
  if (ordered && !submitted && options.example) ordered.unshift(...ordered.splice(options.example, 1));
  return (
    <>
      <form
        className={css.search}
        onSubmit={(event) => {
          event.preventDefault();
          if (wishes.trim() === submitted) void query.refetch();
          else setSubmitted(wishes.trim());
        }}
      >
        <textarea
          aria-label="Как хочется отдохнуть"
          maxLength={4000}
          rows={2}
          placeholder="Например, хочется в Турцию, к морю и древним городам, без смены отеля"
          value={wishes}
          onChange={(event) => setWishes(event.target.value)}
        />
        <button className={css.primary} disabled={!wishes.trim() || query.isFetching}>
          <TravelIcon size={16} /> Подобрать
        </button>
      </form>
      <Feedback query={query} />
      {locked && (
        <p className={css.notice}>
          Билеты и отели сохранятся. Если идея подходит к вашему маршруту, можно сменить только вайб.
        </p>
      )}
      {ordered && (
        <>
          <p className={css.caption}>
            {submitted ? 'По вашим пожеланиям' : 'Готовые идеи'}
            {changed && ' · Нажмите «Подобрать», чтобы учесть текст выше'}
          </p>
          <div className={css.ideas}>
            {ordered.map((idea) => (
              <article key={idea.title}>
                <div className={css.photo}>
                  <img alt="" src={exampleImage(idea) ?? travelImages[idea.landscape]} />
                  <span>{paceLabel[idea.pace]}</span>
                </div>
                <div className={css.body}>
                  <small>{idea.cities.join(' → ')}</small>
                  <h3>{idea.title}</h3>
                  <p>{idea.scene}</p>
                  <ul>
                    {idea.activities.map((a) => (
                      <li key={activityId(a)}>
                        <MapPin size={15} />
                        <span>
                          {a.title}
                          <small>{a.place}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className={css.cost}>{idea.tradeoff}</p>
                  <button
                    className={css.primary}
                    disabled={busy || changed || query.isFetching}
                    onClick={() => onApply(idea, submitted)}
                  >
                    {locked
                      ? fitsTrip(graph, idea)
                        ? 'Применить к поездке'
                        : 'Собрать в новой поездке'
                      : graph?.stages.length
                        ? 'Изменить маршрут'
                        : 'Собрать маршрут'}{' '}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {submitted && (
        <button
          className={css.more}
          onClick={() => {
            setWishes('');
            setSubmitted('');
          }}
        >
          К готовым идеям
        </button>
      )}
    </>
  );
}

function Local({
  graph,
  context,
  busy,
  onSave,
  options,
}: Pick<Props, 'context' | 'busy' | 'onSave' | 'options'> & { graph: BackendTravelGraph }) {
  const cities = destinations(graph);
  const allSaved = savedActivities(graph);
  const [cityId, setCityId] = useState(
    () => cities.find((c) => options.saved && allSaved.some((a) => inCity(c.name, a)))?.id ?? cities[0].id,
  );
  const city = cities.find((c) => c.id === cityId) ?? cities[0];
  const [now, setNow] = useState('');
  const [extra, setExtra] = useState<string[]>();
  const [onlySaved, setOnlySaved] = useState(!!options.saved);
  const idea = currentIdea(graph);
  const included = idea?.activities.filter((a) => inCity(city.name, a)) ?? [];
  const saved = allSaved.filter((a) => inCity(city.name, a));
  const hotelId = graph.selections.hotels.find((s) => s.cityNodeId === city.id)?.hotelNodeId;
  const hotel = graph.nodes.find((n) => n.id === hotelId && n.type === 'hotel' && n.parentCityId === city.id);
  const address = hotel?.type === 'hotel' ? hotel.address || hotel.name : undefined;
  const wishes = [context.slice(0, 3700), city.country, now && 'Прямо сейчас хочу ' + now]
    .filter(Boolean)
    .join('\n');
  const query = useIdeas<{ activities: Activity[] }>(
    !onlySaved && (now || extra || !included.length)
      ? { city: city.name, wishes: wishes || 'Познакомиться с городом', exclude: extra }
      : undefined,
  );
  const activities = onlySaved ? saved : (query.data?.activities ?? (now ? [] : included));
  return (
    <>
      <div className={css.filters}>
        <select
          aria-label="Город для прогулки"
          value={city.id}
          onChange={(e) => {
            setCityId(e.target.value);
            setExtra(undefined);
            setNow('');
          }}
        >
          {cities.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
              {allSaved.some((a) => inCity(c.name, a)) ? ' · ★' : ''}
            </option>
          ))}
        </select>
        {onlySaved && <button onClick={() => setOnlySaved(false)}>Все занятия</button>}
        <button aria-pressed={onlySaved} onClick={() => setOnlySaved(!onlySaved)}>
          <Bookmark size={15} /> Сохранено · {saved.length}
        </button>
      </div>
      {!onlySaved && (
        <>
          <p className={css.caption}>Чего хочется сейчас?</p>
          <div className={css.filters}>
            {['', 'Передохнуть', 'Погулять', 'Поесть местного', 'На экскурсию'].map((item) => (
              <button
                key={item}
                aria-pressed={now === item}
                onClick={() => {
                  setExtra(undefined);
                  setNow(item);
                }}
              >
                {item || 'По вайбу поездки'}
              </button>
            ))}
          </div>
          <Feedback query={query} />
        </>
      )}
      {onlySaved && !saved.length && (
        <p className={css.notice}>
          Здесь будут ваши места в городе {city.name}.{' '}
          <button onClick={() => setOnlySaved(false)}>Выбрать занятия</button>
        </p>
      )}
      <div className={css.places}>
        {activities.map((a) => {
          const pinned = saved.some((s) => activityId(s) === activityId(a));
          const links = mapLinks(a, address);
          return (
            <article key={activityId(a)}>
              <ActivityPhoto activity={a} eager={!onlySaved} />
              <div className={css.placeHeading}>
                <small>{a.place}</small>
                <button
                  disabled={busy}
                  aria-label={(pinned ? 'Убрать из сохранённых — ' : 'Сохранить — ') + a.place}
                  aria-pressed={pinned}
                  onClick={() => onSave(a)}
                >
                  {pinned ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{' '}
                  {pinned ? 'Сохранено' : 'Сохранить'}
                </button>
              </div>
              <h3>{a.title}</h3>
              <p>{a.reason}</p>
              <footer>
                <a target="_blank" rel="noopener noreferrer" href={links.map}>
                  <MapPin size={15} /> На карте <ArrowUpRight size={14} />
                </a>
                {address && (
                  <a target="_blank" rel="noopener noreferrer" href={mapLinks(a).directions}>
                    От меня <ArrowUpRight size={14} />
                  </a>
                )}
                <a target="_blank" rel="noopener noreferrer" href={links.directions}>
                  <Footprints size={15} /> {address ? 'Из отеля' : 'Как добраться'} <ArrowUpRight size={14} />
                </a>
                {(now === 'На экскурсию' || /гидом|экскурси/i.test(a.title)) && (
                  <a target="_blank" rel="noopener noreferrer" href={links.tours}>
                    Найти экскурсии <ArrowUpRight size={14} />
                  </a>
                )}
              </footer>
            </article>
          );
        })}
      </div>
      {!onlySaved && !!activities.length && (
        <button
          className={css.more}
          disabled={query.isFetching}
          onClick={() =>
            setExtra(
              [
                ...new Set([...activities.map((a) => a.place), ...(extra ?? []), ...saved.map((a) => a.place)]),
              ].slice(0, 20),
            )
          }
        >
          Другие занятия
        </button>
      )}
    </>
  );
}

export function VibeDialog(props: Props) {
  const { graph, options, onClose } = props;
  const [tab, setTab] = useState(options.tab);
  useEffect(() => setTab(options.tab), [options]);
  const local = graph && destinations(graph).length > 0;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={css.overlay} />
        <Dialog.Content
          className={css.dialog}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById('vibe-heading')?.focus();
          }}
        >
          <header className={css.head}>
            <Dialog.Title id="vibe-heading" tabIndex={-1}>
              <TravelIcon size={21} /> Вайб поездки
            </Dialog.Title>
            <Dialog.Close aria-label="Закрыть Вайб">
              <X size={21} />
            </Dialog.Close>
          </header>
          <Dialog.Description className={css.description}>
            {graph?.extensions?.vibe?.summary || 'Опишите, как хотите себя чувствовать, или выберите готовую идею.'}
          </Dialog.Description>
          {local && (
            <div className={css.tabs}>
              <button aria-pressed={tab === 'ideas'} onClick={() => setTab('ideas')}>
                Идеи поездки
              </button>
              <button aria-pressed={tab === 'local'} onClick={() => setTab('local')}>
                На месте
              </button>
            </div>
          )}
          {local && tab === 'local' ? <Local {...props} graph={graph} /> : <Compare {...props} />}
          <p className={css.disclaimer}>
            Фото передают настроение. ИИ может ошибаться. Уточните адреса, часы работы и условия посещения перед
            выходом.
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
