import { TravelIcon, TravelWait } from '../vibe/TravelIcon';
import { ArrowUp, Bot, Compass, MapPin, MessageCircleQuestion } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import styled from 'styled-components';

import { VibeCard } from '@/features/travel-planner/vibe/VibeCard';
import type { VibeContent } from '@/domain/travel-graph/backendGraph';

import { Chip } from '@/shared/ui/Chip';
import { IconButton } from '@/shared/ui/IconButton';
import { isBackendTravelGraph, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';

import { streamTravelChat, type TravelChatMessage } from './api/travelChatStream';
import { describeQuestion, formatDateAnswer, parseAssistantMessage } from './clarifications';
import { VibeStarter, type OpenVibe } from '../vibe/VibeStarter';
import type { ExampleTripIdea } from '../vibe/examples';
import { destinations, ideaPrompt, withIdea, type TripIdea } from '@/domain/travel-graph/vibe';
import { optionImages } from './travelImages';

type ChatPanelProps = {
  currentGraph: BackendTravelGraph | Record<string, unknown>;
  onGraphUpdate: (graph: unknown, requestedGraph: BackendTravelGraph | Record<string, unknown>) => void;
  prepareRequestGraph?: (message: string) => BackendTravelGraph | Record<string, unknown>;
  messages: Required<TravelChatMessage>[];
  onMessagesChange: React.Dispatch<React.SetStateAction<Required<TravelChatMessage>[]>>;
  onStreamingChange: (streaming: boolean) => void;
  onVibeConfirm: () => void;
  onOpenVibe: OpenVibe;
  onChooseExample: (idea: ExampleTripIdea) => void;
  onVibeEdit: (content: VibeContent) => void;
  centered?: boolean;
  welcome?: boolean;
  disabled?: boolean;
};

export const initialMessages: Required<TravelChatMessage>[] = [
  { id: 'greeting', role: 'assistant', content: 'Привет! Расскажите, какую поездку планируете. Если пока не знаете город или даты — так и напишите.' },
];

export type ChatPanelHandle = { applyIdea: (idea: TripIdea, wishes: string) => void; sendMessage: (message: string) => void; prepareGraphTransition: () => void; cancel: () => void };

export const ChatPanel = forwardRef<ChatPanelHandle, ChatPanelProps>(function ChatPanel({ currentGraph, onGraphUpdate, prepareRequestGraph, messages, onMessagesChange: setMessages, onStreamingChange, onOpenVibe, onChooseExample, onVibeConfirm, onVibeEdit, centered = false, welcome = false, disabled = false }, ref) {
  const [value, setValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [dates, setDates] = useState<Record<number, { start: string; end: string }>>({});
  const [failedRequest, setFailedRequest] = useState<{ assistantId: string; content: string; idea?: TripIdea }>();
  const hasCurrentGraph = isBackendTravelGraph(currentGraph);
  const hasGraph = hasCurrentGraph && !centered;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composerStartRect = useRef<DOMRect>();
  const activeRequest = useRef<AbortController>();
  const latest = messages[messages.length - 1];
  const parsed = latest?.role === 'assistant' && latest.id !== 'greeting' ? parseAssistantMessage(latest.content) : { message: '', questions: [] };
  const missingDate = hasCurrentGraph && currentGraph.stages.some(stage => !stage.departureDate);
  const parsedLatest = !parsed.questions.length && missingDate && /уточните|нужны уточнения/i.test(parsed.message)
    ? { ...parsed, questions: [describeQuestion('Когда вы планируете отправиться?')] } : parsed;
  const needsAnswer = !isStreaming && parsedLatest.questions.length > 0;
  const invalidDateRange = needsAnswer && parsedLatest.questions.some((_, index) => !answers[index] && dates[index]?.start && dates[index]?.end && dates[index].end < dates[index].start);
  const hasAnswer = needsAnswer && parsedLatest.questions.some((_, index) => Boolean(answers[index]?.trim() || dates[index]?.start || dates[index]?.end));
  useEffect(() => { setAnswers({}); setDates({}); }, [latest?.id]);
  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    if (centered && panelRef.current) panelRef.current.scrollTo({ top: welcome ? 0 : panelRef.current.scrollHeight });
    else messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, streamStatus, centered, needsAnswer, welcome]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.overflowY = input.scrollHeight > 150 ? 'auto' : 'hidden';
    input.style.height = `${input.scrollHeight + 1}px`;
  }, [value, centered, welcome]);

  useLayoutEffect(() => {
    if (centered || !composerStartRect.current || !composerRef.current) return;
    const composer = composerRef.current;
    const end = composer.getBoundingClientRect();
    const start = composerStartRect.current;
    composerStartRect.current = undefined;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && end.width > 0) {
      composer.animate([
        { transformOrigin: 'top left', transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scaleX(${start.width / end.width})` },
        { transformOrigin: 'top left', transform: 'translate(0, 0) scaleX(1)' },
      ], {
        duration: 500, easing: 'cubic-bezier(.22, 1, .36, 1)',
      });
    }
  }, [centered]);

  const send = async (suggestedMessage?: string, answerOverride = answers, retry?: { assistantId: string; content: string; idea?: TripIdea }, idea = retry?.idea) => {
    const freeText = (suggestedMessage ?? value).trim();
    const invalid = !idea && needsAnswer && parsedLatest.questions.some((_, index) => !answerOverride[index] && dates[index]?.start && dates[index]?.end && dates[index].end < dates[index].start);
    if (invalid) return;
    const filledAnswers = needsAnswer && !invalidDateRange ? parsedLatest.questions.flatMap((item, index) => {
      const answer = answerOverride[index]?.trim() || formatDateAnswer(dates[index]?.start, dates[index]?.end);
      return answer ? [`${item.question} ${answer}`] : [];
    }) : [];
    const message = retry?.content ?? [...filledAnswers, freeText].filter(Boolean).join('\n');
    if (!message || isStreaming || disabled) return;

    const requestId = createClientRequestId();
    const userMessage: Required<TravelChatMessage> = { id: `user-${requestId}`, content: message, role: 'user' };
    const assistantMessageId = `assistant-${requestId}`;
    const requestGraph = prepareRequestGraph?.(message) ?? currentGraph;
    const requestHistory = (retry ? messages.filter(item => item.id !== retry.assistantId) : [...messages, userMessage]).slice(-50);
    setMessages(current => [...(retry ? current.filter(item => item.id !== retry.assistantId) : [...current, userMessage]), { id: assistantMessageId, content: '', role: 'assistant' }]);
    setFailedRequest(undefined);
    setValue('');
    setIsStreaming(true);
    onStreamingChange(true);
    setStreamStatus('Подключаюсь к планировщику');
    const controller = new AbortController();
    activeRequest.current = controller;

    try {
      await streamTravelChat({
        client_request_id: requestId,
        chat_history: requestHistory,
        current_graph: requestGraph,
      }, event => {
        if (controller.signal.aborted) return;
        if (event.type === 'assistant.delta') {
          setMessages(current => current.map(item => item.id === assistantMessageId ? { ...item, content: item.content + event.delta } : item));
        }
        if (event.type === 'status') setStreamStatus(event.message);
        if (event.type === 'graph.updated') {
          const graph = event.graph;
          const fresh = isBackendTravelGraph(graph) && (!isBackendTravelGraph(requestGraph) || graph.generatedAt !== requestGraph.generatedAt);
          onGraphUpdate(idea && fresh ? withIdea(graph, idea) : graph, requestGraph);
        }
      }, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      const errorMessage = error instanceof TypeError ? 'Не удалось связаться с планировщиком. Проверьте соединение и попробуйте ещё раз.' : error instanceof Error ? error.message : 'Не удалось получить ответ. Попробуйте ещё раз.';
      setMessages(current => current.map(item => item.id === assistantMessageId ? { ...item, content: errorMessage } : item));
      setFailedRequest({ assistantId: assistantMessageId, content: message, idea });
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
        setIsStreaming(false);
        onStreamingChange(false);
        setStreamStatus(undefined);
      }
    }
  };

  useImperativeHandle(ref, () => ({ applyIdea: (idea, wishes) => { void send(ideaPrompt(idea, wishes), answers, undefined, idea); }, sendMessage: message => { void send(message); }, prepareGraphTransition: () => { composerStartRect.current = composerRef.current?.getBoundingClientRect(); }, cancel: () => { activeRequest.current?.abort(); activeRequest.current = undefined; setIsStreaming(false); onStreamingChange(false); } }));

  return (
    <Panel ref={panelRef} $centered={centered} $welcome={welcome}>
      {welcome && <WelcomeIntro>
        <RouteMark aria-hidden="true"><span><MapPin size={19} /></span><i /><span className="symbol"><TravelIcon size={28} /></span><i /><span><MapPin size={19} /></span></RouteMark>
        <Eyebrow><Compass size={14} aria-hidden="true" /> ВАШ ПЛАН ПУТЕШЕСТВИЯ</Eyebrow>
        <h1>Куда отправимся?</h1>
        <p>Соберём поездку с вашим вайбом.</p>
      </WelcomeIntro>}
      {!welcome && <Messages $centered={centered} aria-label="Переписка о путешествии">
        {messages.map(message => {
          const parsed = message.role === 'assistant' ? parseAssistantMessage(message.content) : undefined;
          const current = message.id === latest?.id;
          const body = parsed ? [parsed.message, ...(!current ? parsed.questions.map(item => item.question) : [])].filter(Boolean).join('\n') : message.content;
          if (current && isStreaming && message.role === 'assistant') return <Message $assistant key={message.id} role="status" aria-live="polite"><TravelWait label={streamStatus || 'Готовим ответ'} /></Message>;
          return body ? <Message $assistant={message.role === 'assistant'} $user={message.role === 'user'} key={message.id}><ReactMarkdown>{body}</ReactMarkdown>{failedRequest?.assistantId === message.id && <RetryButton type="button" disabled={isStreaming || disabled} onClick={() => void send(failedRequest.content, answers, failedRequest)}>Повторить запрос</RetryButton>}</Message> : null;
        })}
        {!hasCurrentGraph && !isStreaming && <Suggestion disabled={disabled} onClick={() => onOpenVibe({ tab: 'ideas', wishes: messages.filter(m => m.role === 'user').map(m => m.content).join('\n') })}>Сравнить идеи поездки</Suggestion>}
        {hasCurrentGraph && <VibeCard local={!!destinations(currentGraph).length} onOpen={tab => onOpenVibe({ tab })} vibe={currentGraph.extensions?.vibe} disabled={disabled || isStreaming} onConfirm={onVibeConfirm} onEdit={onVibeEdit} />}
        <div ref={messagesEndRef} />
      </Messages>}
      {needsAnswer && <Clarification aria-labelledby="clarification-title" role="region">
        <ClarificationTitle id="clarification-title"><span><MessageCircleQuestion size={16} aria-hidden="true" /></span><div><strong>Уточним детали</strong><small>Это поможет подобрать подходящий маршрут</small></div></ClarificationTitle>
        <QuestionList>{parsedLatest.questions.map((item, index) => {
          const date = dates[index] ?? { start: '', end: '' };
          const updateDate = (field: 'start' | 'end', value: string) => {
            setAnswers(current => ({ ...current, [index]: '' }));
            setDates(current => ({ ...current, [index]: { ...(current[index] ?? { start: '', end: '' }), [field]: value } }));
          };
          return <Question key={`${index}-${item.question}`}>
            <p id={`clarification-question-${index}`}>{item.question}</p>
            {item.kind !== 'text' && <DateFields $range={item.kind === 'date_range'}>
              <label><span>{item.dateLabels?.[0] ?? 'Дата'}</span><input type="date" aria-label={`${item.question} ${item.dateLabels?.[0] ?? 'Дата'}`} disabled={disabled} value={date.start} max={date.end || undefined} onChange={event => updateDate('start', event.target.value)} /></label>
              {item.kind === 'date_range' && <label><span>{item.dateLabels?.[1] ?? 'Окончание'}</span><input type="date" aria-label={`${item.question} ${item.dateLabels?.[1] ?? 'Окончание'}`} disabled={disabled} value={date.end} min={date.start || undefined} onChange={event => updateDate('end', event.target.value)} /></label>}
            </DateFields>}
            {date.start && date.end && date.end < date.start && !answers[index] && <DateError role="alert">Дата окончания должна быть не раньше начала.</DateError>}
            {item.options.length > 0 && <ClarificationActions role="group" aria-labelledby={`clarification-question-${index}`}>{item.options.map(option => <AnswerOption type="button" key={option} disabled={disabled} $image={Boolean(optionImages[option])} $selected={answers[index] === option} aria-pressed={answers[index] === option} onClick={() => { const next = { ...answers, [index]: option }; setDates(current => ({ ...current, [index]: { start: '', end: '' } })); if (parsedLatest.questions.length === 1) void send('', next); else setAnswers(next); }}>{optionImages[option] && <img src={optionImages[option]} alt="" loading="lazy" />}<span>{option}</span></AnswerOption>)}</ClarificationActions>}
            {item.kind === 'text' && parsedLatest.questions.length > 1 && <input aria-labelledby={`clarification-question-${index}`} disabled={disabled} value={answers[index] ?? ''} onChange={event => setAnswers(current => ({ ...current, [index]: event.target.value }))} placeholder={item.placeholder || 'Напишите свой ответ'} />}
          </Question>;
        })}</QuestionList>
        {hasAnswer && <AnswerSubmit type="button" disabled={disabled || invalidDateRange} onClick={() => void send('')}>Продолжить <ArrowUp size={15} aria-hidden="true" /></AnswerSubmit>}
      </Clarification>}
      {!welcome && !needsAnswer && <Suggestions>
        {!hasGraph && <Suggestion disabled={isStreaming} onClick={() => void send('Хочу в путешествие, но пока не знаю куда')}>Не знаю куда</Suggestion>}
        <Suggestion disabled={isStreaming} onClick={() => void send('Пока не знаю, предложи варианты')}>Не знаю</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Мне подойдёт любой город')}>Любой город</Suggestion>
        {hasGraph && <>
        <Suggestion disabled={isStreaming} onClick={() => void send('Добавь ещё один город в маршрут')}>Добавить город</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Измени даты поездки')}>Изменить даты</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Сделай маршрут подешевле')}>Подешевле</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Хочу маршрут без пересадок')}>Без пересадок</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => onOpenVibe({ tab: 'local' })}>Что посмотреть</Suggestion>
        </>}
      </Suggestions>}
      <Composer ref={composerRef} $welcome={welcome}>
        <ComposerInput ref={inputRef} rows={welcome ? 3 : 1} aria-label={needsAnswer ? 'Ответ на уточнение' : 'Сообщение планировщику'} disabled={isStreaming || disabled} value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} placeholder={needsAnswer ? 'Ваш ответ…' : welcome ? 'Например, из Москвы в Казань на три дня' : 'Напишите сообщение…'} />
        {welcome && !value && <Examples aria-hidden="true">
          <span>Например, из Москвы в Казань на три дня</span>
          <span>Хочу к морю, с книжкой и без будильника</span>
          <span>Хочу бродить по Стамбулу и искать лучшие кофейни</span>
        </Examples>}
        <ComposerBottom $welcome={welcome}>
          {welcome && <span>По умолчанию: из Москвы, 1 путешественник</span>}
          <SendButton aria-label="Отправить сообщение" disabled={isStreaming || disabled || invalidDateRange || (!value.trim() && !hasAnswer)} size="s" variant="accent" onClick={() => void send()}><ArrowUp size={19} /></SendButton>
        </ComposerBottom>
      </Composer>
      {welcome ? <VibeStarter value={value} open={onOpenVibe} onChooseExample={onChooseExample} disabled={disabled} onSelect={prompt => { setValue(prompt); inputRef.current?.focus(); }} /> : <Disclaimer><Bot size={12} aria-hidden="true" /> AI может ошибаться. Проверяйте важную информацию.</Disclaimer>}
    </Panel>
  );
});

function createClientRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const Panel = styled.aside<{ $centered: boolean; $welcome: boolean }>`
  @media (prefers-reduced-motion: no-preference) {
    @keyframes chat-arrive { from { opacity: 0; translate: 0 7px; filter: blur(2px); } }
    @keyframes chat-pop { from { opacity: 0; transform: translateY(4px) scale(.98); } }
    button:not(:disabled) { transition: transform 180ms cubic-bezier(.2,.8,.2,1), filter 180ms linear; }
    button:enabled:active { transform: scale(.966); }
    button[aria-pressed=true] { animation: chat-pop 190ms cubic-bezier(.2,.8,.2,1); }
    > section, form, details[open] p { animation: chat-arrive 240ms cubic-bezier(.2,.8,.2,1); }
 }
  display: flex;
  flex-direction: column;
  justify-content: ${({ $centered }) => $centered ? 'safe center' : 'flex-start'};
  min-width: 0;
  width: ${({ $centered }) => $centered ? 'min(600px, calc(100vw - 48px))' : '100%'};
  align-self: center;
  flex: 1;
  min-height: 0;
  padding: ${({ $centered, $welcome }) => $centered ? ($welcome ? '30px 6px' : '88px 6px 28px') : '18px 18px 16px'};
  overflow-y: ${({ $centered }) => $centered ? 'auto' : 'hidden'};
  scrollbar-width: thin;
  scrollbar-color: #cbd9ea transparent;
  background: ${({ $centered }) => $centered ? 'transparent' : '#fff'};
  @media (max-width: 760px) { width: 100%; padding: ${({ $centered }) => $centered ? '88px 20px max(24px, env(safe-area-inset-bottom))' : '16px 16px max(16px, env(safe-area-inset-bottom))'}; }
`;
const WelcomeIntro = styled.div`
  @media (prefers-reduced-motion: no-preference) {
    > * { animation: chat-arrive 460ms cubic-bezier(.22,1,.36,1) backwards; }
    > :nth-child(2) { animation-delay: 65ms; }
    h1 { animation-delay: 105ms; }
    p { animation-delay: 150ms; }
 }
  text-align: center;
  h1 { margin: 13px 0 10px; color: #17243b; font-size: clamp(32px, 3.4vw, 46px); line-height: 1.12; letter-spacing: -.045em; }
  p { max-width: 390px; margin: 0 auto; color: #5e6f86; font-size: 15px; line-height: 1.55; }
  @media (max-height: 700px) { h1 { margin-top: 8px; } }
`;
const RouteMark = styled.div`
  @media (prefers-reduced-motion: no-preference) {
    > .symbol { animation: float-symbol 4s ease-in-out infinite; }
    > i { position: relative; }
    > i::after { content: ''; position: absolute; width: 5px; height: 5px; top: -3px; left: 0; border-radius: 50%; background: #3683f1; animation: hop 4s cubic-bezier(.4,0,.4,1) infinite; }
    > i:last-of-type::after { animation-delay: 1.65s; }
    @keyframes hop { 0%, 42%, 100% { opacity: 0; } 7%, 34% { opacity: 1; } 42%, 100% { transform: translateX(48px); } }
    @keyframes float-symbol { 50% { transform: translateY(-3px); } }
 }
  display: flex; align-items: center; justify-content: center; margin: 0 auto 30px;
  > span { display: grid; place-items: center; width: 37px; height: 37px; border: 1px solid #c9ddfa; border-radius: 50%; color: #286ce4; background: #fff; box-shadow: 0 5px 16px #2b5b9810; }
  > .symbol { width: 56px; height: 56px; border-color: var(--theme-accent); color: #fff; background: linear-gradient(135deg, var(--theme-accent), var(--theme-accent-end)); box-shadow: 0 9px 22px #1768e83b; }

  > i { width: 54px; border-top: 1px dashed #9abbe9; }
  @media (max-height: 700px) { margin-bottom: 16px; }
`;
const Eyebrow = styled.div`
  @media (prefers-reduced-motion: no-preference) { svg { animation: orient 7s cubic-bezier(.4,0,.25,1) infinite; } @keyframes orient { 40%, 70% { transform: rotate(0); } 50% { transform: rotate(-32deg); } 60% { transform: rotate(12deg); } } }
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; color: #3067b9; font-size: 10px; font-weight: 750; letter-spacing: .12em;
`;
const Messages = styled.div<{ $centered: boolean }>`
  display: flex;
  flex: ${({ $centered }) => $centered ? '0 0 auto' : '1'};
  flex-direction: column;
  gap: 10px;
  max-height: none;
  padding: ${({ $centered }) => $centered ? '4px 2px 16px' : '20px 0 16px'};
  overflow-y: ${({ $centered }) => $centered ? 'visible' : 'auto'};
  scrollbar-width: thin;
  scrollbar-color: #cbd9ea transparent;
`;
const Message = styled.div<{ $assistant?: boolean; $user?: boolean }>`
  @media (prefers-reduced-motion: no-preference) { &:last-of-type, &:nth-last-child(2), &[role=status] { animation: chat-pop 210ms cubic-bezier(.2,.8,.2,1); } }
  align-self: ${props => (props.$user ? 'flex-end' : 'flex-start')};
  max-width: 92%;
  margin: 0;
  padding: 10px 11px;
  border-radius: ${props => (props.$user ? '14px 14px 4px 14px' : '14px 14px 14px 4px')};
  color: ${props => (props.$user ? '#fff' : '#344257')};
  background: ${props => (props.$user ? '#1768e8' : '#f1f5fa')};
  font-size: 13px;
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
  p { margin: 0 0 .65em; white-space: pre-wrap; }
  p:last-child { margin-bottom: 0; }
  ul, ol { margin: .4em 0; padding-left: 1.4em; }
  a { color: inherit; text-decoration: underline; }
  pre { overflow-x: auto; }
`;
const RetryButton = styled.button`
  display: block; margin-top: 9px; padding: 7px 10px; border: 1px solid #c5dafa; border-radius: 8px; color: #145bcc; background: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .5; cursor: not-allowed; }
`;
const Suggestions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 0 13px;
`;
const Suggestion = styled(Chip)`
  font-size: 11px;
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .55; cursor: default; }
`;
const Clarification = styled.section`
  @media (prefers-reduced-motion: no-preference) { animation: chat-arrive 280ms cubic-bezier(.2,.8,.2,1); }
  flex: 0 0 auto;
  margin: 0 0 12px;
  padding: 16px;
  border: 1px solid #e1eaf5;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 8px 26px #29466b0d;
  color: #243650;
`;
const ClarificationTitle = styled.div`
  display: flex; align-items: center; gap: 10px; margin-bottom: 15px;
  > span { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 10px; background: #edf5ff; color: #1768e8; }
  > div { display: grid; gap: 3px; }
  strong { color: #243650; font-size: 13px; }
  small { color: #718198; font-size: 11px; line-height: 1.3; }
`;
const ClarificationActions = styled.div`
  display: flex; flex-wrap: wrap; gap: 6px;
`;
const QuestionList = styled.div`display: grid; gap: 16px; max-height: min(40dvh, 360px); overflow-y: auto; padding: 2px 4px 2px 0; scrollbar-width: thin; scrollbar-color: #cbd9ea transparent;`;
const Question = styled.div`
  display: grid; gap: 9px;
  p { margin: 0; color: #243650; font-size: 13px; font-weight: 650; line-height: 1.4; }
  input { min-width: 0; width: 100%; min-height: 38px; padding: 8px 10px; border: 1px solid #dce6f2; border-radius: 9px; background: #fafcff; color: #243650; font: inherit; font-size: 12px; color-scheme: light; }
  input:focus-visible { outline: 2px solid #146ff5; outline-offset: 1px; }
`;
const DateFields = styled.div<{ $range: boolean }>`
  display: grid; grid-template-columns: ${({ $range }) => $range ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)'}; gap: 8px;
  label { display: grid; min-width: 0; gap: 5px; }
  label span { color: #61728b; font-size: 11px; font-weight: 600; }
  @media (max-width: 340px) { grid-template-columns: 1fr; }
`;
const DateError = styled.span`color: #a43838; font-size: 11px; line-height: 1.35;`;
const AnswerOption = styled.button<{ $selected: boolean; $image: boolean }>`
  overflow: hidden;
  ${props => props.$image ? 'display: grid; width: 112px; padding: 0; text-align: left;' : ''}
  img { display: block; width: 100%; height: 62px; object-fit: cover; }
  ${props => props.$image ? 'span { padding: 8px 10px; }' : ''}
  min-height: 34px; padding: ${props => props.$image ? '0' : '7px 11px'}; border: 1px solid ${props => props.$selected ? '#80b3fb' : '#e1e9f3'}; border-radius: 9px; color: ${props => props.$selected ? '#0756c9' : '#526780'}; background: ${props => props.$selected ? '#eaf3ff' : '#f7f9fc'}; font-size: 11px; font-weight: 650; cursor: pointer;
  &:hover:not(:disabled) { border-color: #a9cafa; color: #145bcc; }
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .5; cursor: not-allowed; }
`;
const AnswerSubmit = styled.button`
  display: inline-flex; align-items: center; gap: 6px; min-height: 38px; margin-top: 14px; padding: 8px 13px; border: 0; border-radius: 9px; background: #146ff5; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
  svg { transform: rotate(45deg); }
  &:disabled { opacity: .5; cursor: not-allowed; }
  &:focus-visible { outline: 2px solid #0756c9; outline-offset: 2px; }
`;
const Composer = styled.div<{ $welcome: boolean }>`
  position: relative;
  @media (prefers-reduced-motion: no-preference) {
    textarea:has(+ [aria-hidden=true])::placeholder { opacity: 0; }
    textarea:focus + [aria-hidden=true] { visibility: hidden; }
    transition: box-shadow 230ms cubic-bezier(.2,.82,.22,1);
    ${({ $welcome }) => $welcome && 'animation: chat-arrive 420ms 125ms cubic-bezier(.2,.82,.22,1) backwards;'} }
  display: flex;
  flex-direction: ${({ $welcome }) => $welcome ? 'column' : 'row'};
  align-items: ${({ $welcome }) => $welcome ? 'stretch' : 'flex-end'};
  gap: ${({ $welcome }) => $welcome ? '12px' : '8px'};
  margin-top: ${({ $welcome }) => $welcome ? '26px' : '0'};
  padding: ${({ $welcome }) => $welcome ? '18px 18px 12px' : '9px 10px'};
  border: 1px solid ${({ $welcome }) => $welcome ? '#d5e2f4' : '#dfe5ed'};
  border-radius: ${({ $welcome }) => $welcome ? '18px' : '14px'};
  background: #fff;
  box-shadow: ${({ $welcome }) => $welcome ? '0 20px 54px rgba(43, 82, 133, .12), 0 3px 12px rgba(43, 82, 133, .05)' : '0 3px 12px rgba(43, 82, 133, .04)'};
  &:focus-within { border-color: #7eaff0; box-shadow: 0 0 0 3px #dcecff, 0 12px 32px #2b528512; }
`;
const Examples = styled.div`
  display: none;
  @media (prefers-reduced-motion: no-preference) {
    display: grid; position: absolute; inset: 20px 18px auto; pointer-events: none;
    color: #788ca7; font: 14px/1.5 var(--app-font-family-text);
    span { grid-area: 1/1; opacity: 0; animation: hint-cycle 16.5s cubic-bezier(.22,.85,.25,1) infinite; }
    span:first-child { animation-delay: -1s; }
    span:nth-child(2) { animation-delay: -12s; }
    span:nth-child(3) { animation-delay: -6.5s; }
    @keyframes hint-cycle {
      0% { opacity: 0; transform: translateY(5px); }
      2.5%, 31% { opacity: 1; transform: none; }
      33.33%, 100% { opacity: 0; transform: translateY(-4px); }
    }
  }
  @media (max-width: 760px) { font-size: 16px; }
`;
const ComposerInput = styled.textarea`
  display: block; flex: 1; width: 100%; min-width: 0; min-height: 22px; max-height: 150px; padding: 2px 0; border: 0; outline: 0; resize: none; overflow-y: auto; color: #263b58; background: transparent; font: 14px/1.5 var(--app-font-family-text);
  &::placeholder { color: #8797aa; }
  @media (max-width: 760px) { font-size: 16px; }
`;
const ComposerBottom = styled.div<{ $welcome: boolean }>`
  display: flex; align-items: center; justify-content: ${({ $welcome }) => $welcome ? 'space-between' : 'flex-end'}; gap: 10px;
  > span { color: #77889e; font-size: 11px; text-align: left; }
`;
const SendButton = styled(IconButton)`
  @media (prefers-reduced-motion: no-preference) {
    svg { transition: transform 220ms cubic-bezier(.22,1,.36,1); }
    &:enabled svg { animation: send-ready 320ms cubic-bezier(.22,1,.36,1); }
    &:enabled:hover svg { transform: translateY(-2px); }
    @keyframes send-ready { 40% { transform: translateY(-3px); } }
 }
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(135deg, var(--theme-accent), var(--theme-accent-end));
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 3px; }
`;
const Disclaimer = styled.p`
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 9px 0 0;
  color: #78889a;
  font-size: 10px;
`;
