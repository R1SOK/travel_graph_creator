import { ActivityPhoto } from '../vibe/ActivityPhoto';
import { TravelWait } from '../vibe/TravelIcon';
import { useState } from 'react';
import { activityId, currentIdea, destinations, mapLinks, savedActivities, vibeFlight } from '@/domain/travel-graph/vibe';
import { curatedOffers } from '@/domain/travel-graph/offerSelection';
import type { TransportChoice } from '@/domain/travel-graph/transportDecisions';
import { formatAirportTime } from '@/domain/travel-graph/flightConnections';
import { ArrowLeft, ArrowUpRight, BedDouble, Bus, Check, CircleAlert, Plane, TrainFront, Users } from 'lucide-react';
import { Dialog } from 'radix-ui';
import type { BackendTravelGraph, Money } from '@/domain/travel-graph/backendGraph';
import { totals, type CheckoutItem, type CheckoutLink } from '@/domain/travel-graph/checkout';
import { flightSummary, formatMinutes } from '@/domain/travel-graph/flightConnections';
import { useCheckout } from './useCheckout';
import css from './checkout.module.css';

const modes: Record<string, string> = { avia: 'Перелёт', railway: 'Поезд', bus: 'Автобус', etrain: 'Электричка' };
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function date(value?: string | null) {
  if (!value) return '';
  const day = Date.parse(value.slice(0, 10));
  return Number.isFinite(day) ? dateFormat.format(day) : value;
}

function money(price: Money) {
  return (price.basis === 'from' ? 'от ' : '') + number.format(price.amount) + ' ' + (price.currency === 'RUB' ? '₽' : price.currency);
}

function Details({ item }: { item: CheckoutItem }) {
  const { hotel, option } = item;
  if (hotel) {
    const { stay, summary: { bestOffer: rate } } = hotel;
    return <>
      <strong>{date(stay.checkIn)} — {date(stay.checkOut)} · {stay.nights} ноч. · {stay.adults + (stay.childrenAges?.length ?? 0)} чел.</strong>
      {hotel.address && <p>{hotel.address}</p>}
      <p>{[rate?.roomName, rate?.mealName || (rate?.breakfastIncluded && 'Завтрак включён'),
        rate?.freeCancellation && 'Бесплатная отмена', rate?.payAtHotel && 'Можно оплатить в отеле',
        rate?.payOnline && 'Онлайн-оплата'].filter(v => typeof v === 'string').join(' · ')}</p>
    </>;
  }
  if (!option) return item.date ? <p>{date(item.date)}</p> : null;
  const segments = option.extensions?.segmentDetailsAvailable === false ? [] : option.segments ?? [];
  const time = (stamp: string) => date(stamp) + ', ' + stamp.slice(11, 16);
  return <>
    <strong>{time(option.departureAt)} → {time(option.arrivalAt)}</strong>
    <p>{[option.carriers?.join(', '), segments.map(s => s.number).filter(Boolean).join(' / '),
      option.durationMin > 0 && formatMinutes(option.durationMin), item.mode === 'avia' && flightSummary(option)].filter(Boolean).join(' · ')}</p>
    {segments.length > 0 && <p>{segments[0].from.label} → {segments[segments.length - 1].to.label}</p>}
    {item.mode === 'railway' && item.price?.basis === 'from' && item.counted && <p>Для всей группы по минимальному тарифу. Цена зависит от выбранных мест.</p>}
    {segments.length > 1 && <p>Через {segments.slice(0, -1).map(s => s.to.label).join(', ')}</p>}
    {item.separate && <p className={css.warning}>{option.extensions?.selfTransferNote || 'Самостоятельная пересадка.'} Каждый билет нужно оформить и оплатить отдельно. Проверьте все участки до покупки.</p>}
  </>;
}

type Props = {
  chat: string;
  graph: BackendTravelGraph;
  title: string;
  people: number;
  busy: boolean;
  onClose: () => void;
  onVibe: () => void;
  onEdit: (item: CheckoutItem) => void;
  onReplace: (choice: TransportChoice) => void;
};

export function Checkout({ chat, graph, title, people, busy, onClose, onVibe, onEdit, onReplace }: Props) {
  const [editing, setEditing] = useState<string>();
  const alternatives = editing ? curatedOffers(graph, editing) : undefined;
  const { rows, storageError, visit, mark, skip, edit } = useCheckout(graph, chat);
  const intent = graph.extensions?.tripIntent;
  const idea = currentIdea(graph);
  const places = savedActivities(graph);
  const preview = places.length ? places : idea?.activities ?? [];
  const hasStops = destinations(graph).length > 0;
  const selected = rows.filter(r => r.item.selected);
  const sums = totals(selected.map(r => r.item));
  const estimate = sums.map(money).join(' + ') || 'Цена уточняется';
  const excluded = selected.filter(r => !r.item.counted).length;
  const demoCount = selected.filter(r => r.item.option?.extensions?.synthetic).length;
  const unknownPrices = excluded - demoCount;
  const marked = selected.filter(r => r.marked).length;
  const next = rows.find(row => !row.marked && (row.loading || row.next >= 0));
  const pending = rows.filter(r => r.item.selected && !r.marked && !r.loading && !r.links.length);
  const dates = [date(intent?.startDate), date(intent?.endDate)].filter(Boolean).join(' — ');
  function linkTo(row: typeof rows[number], link: CheckoutLink, main = false) {
    return <a key={link.url + link.label} className={main ? css.primary : css.link} href={link.url} target="_blank" rel="noopener noreferrer"
      onClick={() => visit(row, link)}>{link.label} <ArrowUpRight size={16} aria-hidden /></a>;
  }

  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={css.overlay}/>
      <Dialog.Content className={css.screen}>
        <div className={css.wrap}>
          <Dialog.Close className={css.back}><ArrowLeft size={17} /> К маршруту</Dialog.Close>
          <Dialog.Title className={css.title}>Оформление поездки</Dialog.Title>
          <div className={css.meta}><b>{title}</b>{dates && <span>{dates}</span>}{people > 0 && <span><Users size={15}/> {people} чел.</span>}</div>
          <Dialog.Description className={css.description}>Билеты и отели оформляются отдельно в новых вкладках Туту. Перед оплатой проверьте цену, наличие и число путешественников. Время местное.</Dialog.Description>
          {hasStops && <section className={css.vibe}>
            <div>
              <strong>Вайб поездки{idea ? ' · ' + idea.title : ''}</strong>
              {!idea && graph.extensions?.vibe && <p>{graph.extensions.vibe.summary}</p>}
              {preview.length > 0 && <p>{places.length ? 'Сохранено' : 'Идеи на месте'} · {preview.length}</p>}
              <small>Занятия не входят в стоимость поездки.</small>
            </div>
            <button disabled={busy} onClick={onVibe}>{marked && marked === selected.length ? 'Я на месте' : 'Чем заняться на месте'} <ArrowUpRight size={16}/></button>
            {preview.length > 0 && (
              <ul className={css.activities} aria-label={places.length ? 'Сохранённые занятия' : 'Идеи на месте'}>
                {preview.map(activity => (
                  <li key={activityId(activity)}>
                    <ActivityPhoto activity={activity} />
                    <a href={mapLinks(activity).map} target="_blank" rel="noopener noreferrer"
                      aria-label={activity.place + ' на карте, ' + activity.city}>
                      <span>{activity.title}<small>{activity.city} · {activity.place}</small></span>
                      <ArrowUpRight size={16} aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>}
          {busy && <p role="status"><TravelWait label="Обновляем маршрут" /></p>}
          <div className={css.layout}>
            <ol className={css.list}>
              {rows.map((row, i) => {
                const { item, links, search, visited, skipped, loading, error } = row;
                const synthetic = item.option?.extensions?.synthetic;
                const changing = item.type === 'transport' && editing === item.target;
                const Icon = item.type === 'hotel' ? BedDouble : item.mode === 'avia' ? Plane : item.mode === 'bus' ? Bus : TrainFront;
                const type = item.type === 'hotel' ? 'Проживание' : modes[item.mode ?? ''] || 'Транспорт';
                const destination = links[0]?.destination;
                const match = !item.problem && item.mode === 'avia' && item.option && vibeFlight(graph, item.target, item.option);
                return <li key={item.id} className={css.card}>
                  <div className={css.top}>
                    <div className={css.icon}><Icon size={20}/></div>
                    <div className={css.name}><small>{i+1} · {type}</small><h2>{item.title}</h2></div>
                    {item.selected && <div className={css.price}>{item.price ? <>
                      <b>{money(item.price)}</b>
                      <small>{synthetic ? 'ориентир за всех' : item.price.basis === 'per_person' ? 'за место' : item.price.basis === 'stay_total' ? 'за проживание' : item.counted ? 'за этап' : 'вне суммы'}</small>
                    </> : <small>Цена уточняется</small>}</div>}
                  </div>
                  <div className={css.details}>
                    {!skipped && <Details item={item}/>}
                    {match && <p className={css.match}>Под ваш вайб · {match} · Прямой рейс</p>}
                    {skipped ? <p>Проживание не требуется</p> : item.problem ? <p className={css.warning}>{item.problem}</p>
                      : loading ? <p role="status"><TravelWait label="Готовим ссылку Туту" /></p>
                      : !links.length ? <p className={css.warning}>Ссылка недоступна. Обновите поиск или измените выбор.</p>
                      : destination === 'search' ? <p className={css.warning}>{row.note || 'Откроется поиск. Найдите выбранный билет по времени и перевозчику.'}</p>
                      : destination === 'hotel' ? <p>На Туту выберите номер и проверьте тариф.</p>
                      : item.mode === 'avia' ? <p>Если откроется поиск, выберите тот же рейс.</p> : null}
                    {error && <p className={css.warning}>Не удалось обновить ссылку. <button onClick={() => void row.retry()}>Повторить</button></p>}
                  </div>
                  <div className={css.actions}>
                    {!skipped && <button disabled={busy} onClick={() => {
                      edit(item);
                      if (item.type === 'transport' && item.selected && !item.problem) setEditing(changing ? undefined : item.target);
                      else onEdit(item);
                    }}>{changing ? 'Отмена' : synthetic ? 'Обновить поиск' : item.selected ? 'Изменить выбор' : item.type === 'hotel' ? 'Выбрать отель' : 'Выбрать билет'}</button>}
                    {item.type === 'hotel' && !item.selected && <button onClick={() => skip(item,!skipped)}>{skipped ? 'Вернуть выбор отеля' : 'Без проживания'}</button>}
                    {!busy && !loading && links.map((link, index) => <span className={css.action} key={index}>
                      {links.length > 1 && visited.includes(link.destination + index) && <Check size={15} aria-label="Переходили"/>}{linkTo(row, link)}
                    </span>)}
                    {!busy && !loading && search && linkTo(row, { url: search, destination: 'search', label: 'Поиск на Туту' })}
                  </div>
                  {changing && alternatives && <div className={css.alternatives}>
                    <h3>Другие билеты на этот этап</h3>
                    <p>Проверьте время пересадок и даты отеля. Остальные выбранные билеты и отели сохранятся.</p>
                    {alternatives.visible.length + alternatives.remaining.length <= 1 ? <p>Других билетов пока нет.</p> : <select aria-label="Другие билеты" defaultValue="" disabled={busy} onChange={event => {
                      const option = [...alternatives.visible, ...alternatives.remaining][Number(event.currentTarget.value)];
                      if (!option || !event.currentTarget.value) return;
                      onReplace({ stageId: item.target, edgeId: option.edge.id, optionId: option.option.id });
                      setEditing(undefined);
                    }}>
                      <option value="" disabled>Выберите другой билет</option>
                      {[...alternatives.visible, ...alternatives.remaining].map(({ edge, option }, index) => option !== item.option &&
                        <option key={index} value={index}>{[modes[edge.mode], option.carriers?.join(', '),
                          formatAirportTime(option.departureAt) + ' → ' + formatAirportTime(option.arrivalAt),
                          option.price?.amount ? money(option.price) + (['railway', 'etrain'].includes(edge.mode) ? ' за место' : '') : 'Цена уточняется',
                          option.extensions?.selfTransfer && 'Самостоятельная пересадка'].filter(Boolean).join(' · ')}</option>)}
                    </select>}
                    <button disabled={busy} onClick={() => onEdit(item)}>Открыть на схеме</button>
                  </div>}
                  {(!!visited.length || row.marked) && <div className={css.status}>
                    <span>{row.marked ? 'Отмечено вами' : 'Вы переходили на Туту'}</span>
                    <label><input type="checkbox" checked={!!row.marked} onChange={e => mark(item, e.target.checked)}/> Я всё оформил{links.length > 1 && ' по этому этапу'}</label>
                  </div>}
                </li>;
              })}
              {!rows.length && <li className={css.card}>Сначала добавьте в маршрут билеты или отель.</li>}
            </ol>
            <aside className={css.summary} aria-label="Стоимость и следующий шаг">
              <div className={css.breakdown}>
                <h2>Стоимость поездки</h2>
                {selected.map(({item}) => <div key={item.id}><span>{item.title}</span><b>{item.counted && item.price ? money(item.price) : '—'}</b></div>)}
              </div>
              <div className={css.total}><span>{excluded ? 'По известным ценам' : 'Ориентировочно'}</span>
                <strong>{estimate}</strong>
              </div>
              {!!unknownPrices && <p>В сумму не вошли позиции без полной цены за всех путешественников ({unknownPrices}).</p>}
              {!!demoCount && <p>Ориентировочная стоимость демо-билетов не входит в сумму ({demoCount}).</p>}
              {pending.length > 0 && <p className={css.warning}><CircleAlert size={14}/> Проверьте позиции без ссылки ({pending.length}).</p>}
              {storageError && <p role="alert">Не удалось сохранить отметки на этом устройстве.</p>}
              <div className={css.next} aria-live="polite">
                {busy || next?.loading ? <span><TravelWait label="Готовим оформление" /></span> : next ? <>
                  <span>Далее · {next.item.title}</span>
                  <small className={css.mobileTotal}>{excluded ? 'По известным ценам' : 'Ориентировочно'} · {estimate}</small>
                  {linkTo(next, next.links[next.next], true)}
                </> : <>
                  <strong>{!selected.length ? 'Пока нет выбранных предложений' : marked === selected.length ? 'Вы отметили все выбранные позиции' : pending.length ? 'Проверьте маршрут' : 'Вы открыли все доступные ссылки'}</strong>
                  <Dialog.Close className={css.primary}>К маршруту</Dialog.Close>
                </>}
              </div>
              <p>Отметки об оформлении ставите вы. Статус оплаты проверяйте на Туту.</p>
            </aside>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
