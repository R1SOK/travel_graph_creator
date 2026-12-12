import { TravelIcon } from '@/features/travel-planner/vibe/TravelIcon';
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StarterIdeas } from '../chat/StarterIdeas';
import { examples, type ExampleTripIdea } from './examples';
import css from './vibe.module.css';

export type OpenVibe = (options: {
  tab: 'ideas' | 'local';
  wishes?: string;
  example?: number;
  saved?: boolean;
}) => void;

export function VibeStarter({
  disabled,
  value,
  open,
  onSelect,
  onChooseExample,
}: {
  disabled: boolean;
  value: string;
  open: OpenVibe;
  onSelect: (prompt: string) => void;
  onChooseExample: (idea: ExampleTripIdea) => void;
}) {
  const [more, setMore] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [position, setPosition] = useState(0);
  const rail = useRef<HTMLDivElement>(null);

  const move = useCallback((direction: 1 | -1) => {
    const element = rail.current;
    if (!element) return;
    const card = element.firstElementChild as HTMLElement | null;
    const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
    const step = (card?.offsetWidth ?? element.clientWidth) + gap;
    const end = element.scrollWidth - element.clientWidth;
    const wrap = direction === 1 && element.scrollLeft >= end - 2;
    const left = wrap ? 0 : Math.max(0, Math.min(end, element.scrollLeft + step * direction));
    element.scrollTo({ left, behavior: wrap || reducedMotion ? 'auto' : 'smooth' });
  }, [reducedMotion]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    const updateVisibility = () => setHidden(document.hidden);
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => { media.removeEventListener('change', updateMotion); document.removeEventListener('visibilitychange', updateVisibility); };
  }, []);
  useEffect(() => {
    if (paused || hovered || focused || hidden || reducedMotion || disabled) return;
    const timer = window.setInterval(() => move(1), 5500);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, hidden, reducedMotion, disabled, move]);

  return (
    <section className={css.starter}>
      <header>
        <strong><TravelIcon size={16} /> Вайб поездки</strong>
        <button disabled={disabled} onClick={() => open({ tab: 'ideas', wishes: value })}>
          {value.trim() ? 'Подобрать по описанию' : 'Подобрать свой'} <ArrowUpRight size={16} />
        </button>
      </header>
      <div
        className={css.carousel}
        role="region"
        aria-roledescription="карусель"
        aria-label="Готовые поездки по настроению"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}
        onTouchStart={() => setPaused(true)}
      >
        <div className={css.carouselHeading}>
          <span>Готовые идеи <small>· {examples.length} маршрутов</small></span>
          <div className={css.carouselControls}>
            <span className={css.counter} aria-hidden="true">{position + 1} / {examples.length}</span>
            {!reducedMotion && <button type="button" className={css.control} aria-label={paused ? 'Возобновить смену поездок' : 'Приостановить смену поездок'} aria-pressed={paused} onClick={() => setPaused((current) => !current)}>{paused ? <Play size={14} /> : <Pause size={14} />}</button>}
            <button type="button" className={css.control} aria-label="Предыдущие поездки" disabled={disabled || position === 0} onClick={() => move(-1)}><ArrowLeft size={15} /></button>
            <button type="button" className={css.control} aria-label="Следующие поездки" disabled={disabled} onClick={() => move(1)}><ArrowRight size={15} /></button>
          </div>
        </div>
        <div
          className={css.tiles}
          ref={rail}
          aria-live="off"
          onScroll={(event) => {
            const element = event.currentTarget;
            const card = element.firstElementChild as HTMLElement | null;
            const step = (card?.offsetWidth ?? element.clientWidth) + (Number.parseFloat(getComputedStyle(element).columnGap) || 0);
            setPosition(Math.min(examples.length - 1, Math.round(element.scrollLeft / step)));
          }}
        >
          {examples.map((idea, index) => (
            <button key={idea.id} type="button" disabled={disabled} aria-label={`${idea.cities.join(' — ')}. ${idea.title}. Идея ${index + 1} из ${examples.length}`} onClick={() => onChooseExample(idea)}>
              <img src={idea.image} alt="" loading={index < 3 ? 'eager' : 'lazy'} />
              <div><small>{idea.cities.join(' → ')}</small>{idea.title}</div>
            </button>
          ))}
        </div>
      </div>
      <div className={css.starterFooter}>
        <button className={css.more} aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Скрыть примеры' : 'Ещё примеры запросов'}
        </button>
        <a href="/travel-images/SOURCES.md" target="_blank" rel="noopener noreferrer">Фото и авторы</a>
      </div>
      {more && <StarterIdeas disabled={disabled} onSelect={onSelect} />}
    </section>
  );
}
