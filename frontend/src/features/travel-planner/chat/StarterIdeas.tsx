import { ArrowRight, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { travelImages } from './travelImages';

const ideas = [
  { label: 'Выходные в Казани', prompt: 'Хочу из Москвы в Казань на три дня. Помоги спланировать поездку.' },
  { label: 'К морю на неделю', prompt: 'Хочу к морю на неделю. Помоги выбрать направление и спланировать поездку.' },
  { label: 'Несколько городов', prompt: 'Хочу посетить несколько городов за десять дней. Помоги составить маршрут.' },
  { label: 'Горы и природа', prompt: 'Хочу на неделю в горы и на природу. Предложи несколько направлений и маршрут.' },
  { label: 'Путешествие на поезде', prompt: 'Хочу устроить путешествие на поезде. Предложи красивый маршрут на несколько дней.' },
  { label: 'Отдых с детьми', prompt: 'Хочу спланировать поездку с детьми. Помоги выбрать направление и подходящее жильё.' },
  { label: 'Гастротур на выходные', prompt: 'Хочу в гастрономическое путешествие на выходные. Предложи города и план поездки.' },
  { label: 'Путешествие вдвоём', prompt: 'Хочу спланировать романтическое путешествие вдвоём. Предложи несколько направлений.' },
  { label: 'Недорого и интересно', prompt: 'Хочу недорогое путешествие на несколько дней. Помоги выбрать направление и составить маршрут.' },
  { label: 'Города у воды', prompt: 'Хочу посетить несколько красивых городов у воды. Помоги составить маршрут.' },
  { label: 'Море зимой', prompt: 'Хочу к тёплому морю зимой. Предложи направления и помоги спланировать поездку.' },
  { label: 'Короткая перезагрузка', prompt: 'Хочу ненадолго сменить обстановку и отдохнуть. Предложи идеи поездки на 2–3 дня.' },
];

export function StarterIdeas({ disabled, onSelect }: { disabled: boolean; onSelect: (prompt: string) => void }) {
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const rail = useRef<HTMLDivElement>(null);
  const rotate = useCallback(() => {
    const element = rail.current;
    if (!element) return;
    const card = element.firstElementChild as HTMLElement | null;
    const step = (card?.offsetWidth ?? element.clientWidth) + 8;
    const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4;
    element.scrollTo({ left: atEnd ? 0 : element.scrollLeft + step, behavior: reducedMotion ? 'auto' : 'smooth' });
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
    const timer = window.setInterval(rotate, 3400);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, hidden, reducedMotion, disabled, rotate]);

  return <Ideas onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    <header><span>Или начните с идеи</span><div>
      {!reducedMotion && <button type="button" className="pause" aria-label={paused ? 'Возобновить смену идей' : 'Приостановить смену идей'} aria-pressed={paused} onClick={() => setPaused(current => !current)}>{paused ? <Play size={13} /> : <Pause size={13} />}</button>}
      <button type="button" className="next" disabled={disabled} onClick={rotate}>Другие идеи <ArrowRight size={14} /></button>
    </div></header>
    <div className="slots" ref={rail} aria-label="Идеи путешествий" aria-live="off">{ideas.map((idea, index) => <IdeaButton type="button" key={idea.label} disabled={disabled} onClick={() => onSelect(idea.prompt)}><img src={[travelImages.kazan, travelImages.sea, travelImages.city, travelImages.mountains, travelImages.train, travelImages.sea, travelImages.city, travelImages.mountains, travelImages.nature, travelImages.city, travelImages.sea, travelImages.nature][index]} alt="" loading={index < 3 ? 'eager' : 'lazy'} /><span>{idea.label}</span></IdeaButton>)}</div>
  </Ideas>;
}

const Ideas = styled.div`
  margin-top: 24px;
  header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; color: #718198; font-size: 12px; }
  header > div { display: flex; align-items: center; gap: 5px; }
  header button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 32px; border: 0; border-radius: 8px; background: transparent; color: #53729a; font: inherit; font-weight: 650; cursor: pointer; }
  header button:hover:not(:disabled) { color: #145bcc; background: #e8f1ff; }
  header button:disabled { opacity: .5; cursor: not-allowed; }
  .pause { width: 32px; }
  .next { padding: 0 7px; }
  .slots { display: flex; gap: 8px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: thin; scrollbar-color: #cbd9ea transparent; padding: 2px 2px 6px; }
  button:focus-visible { outline: 2px solid #146ff5; outline-offset: 3px; }
`;
const IdeaButton = styled.button`
  position: relative; flex: 0 0 calc((100% - 16px) / 3); min-width: 0; min-height: 112px; overflow: hidden; scroll-snap-align: start; padding: 12px; border: 0; border-radius: 13px; background: #6386a1; color: #fff; font-size: 12px; font-weight: 700; line-height: 1.25; text-align: left; cursor: pointer;
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  &::after { position: absolute; inset: 0; content: ''; background: linear-gradient(0deg, #10243ddd, transparent 80%); }
  span { position: absolute; z-index: 1; bottom: 11px; left: 11px; right: 11px; }
  &:hover:not(:disabled) img { transform: scale(1.04); }
  img { transition: transform 240ms cubic-bezier(.22, 1, .36, 1); }
  &:disabled { opacity: .5; cursor: not-allowed; }
  @media (prefers-reduced-motion: reduce) { img { transition: none; } }
  @media (max-width: 480px) { flex-basis: calc((100% - 8px) / 2); min-height: 102px; }
`;
