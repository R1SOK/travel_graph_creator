import { ArrowUp, Bot, MessageCircleQuestion, Paperclip } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';

import { Chip } from '@/shared/ui/Chip';
import { IconButton } from '@/shared/ui/IconButton';
import { TextInput } from '@/shared/ui/TextInput';
import { isBackendTravelGraph, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';

import { streamTravelChat, type TravelChatMessage } from './api/travelChatStream';
import { parseAssistantMessage } from './clarifications';

type ChatPanelProps = {
  currentGraph: BackendTravelGraph | Record<string, unknown>;
  onGraphUpdate: (graph: unknown) => void;
  messages: Required<TravelChatMessage>[];
  onMessagesChange: React.Dispatch<React.SetStateAction<Required<TravelChatMessage>[]>>;
  onStreamingChange: (streaming: boolean) => void;
  disabled?: boolean;
};

export const initialMessages: Required<TravelChatMessage>[] = [
  { id: 'greeting', role: 'assistant', content: 'Привет! Расскажите, какую поездку планируете. Если пока не знаете город или даты — так и напишите.' },
];

export function ChatPanel({ currentGraph, onGraphUpdate, messages, onMessagesChange: setMessages, onStreamingChange, disabled = false }: ChatPanelProps) {
  const [value, setValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const hasGraph = isBackendTravelGraph(currentGraph);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const latest = messages[messages.length - 1];
  const parsedLatest = latest?.role === 'assistant' && latest.id !== 'greeting' ? parseAssistantMessage(latest.content) : { message: '', questions: [] };
  const needsAnswer = !isStreaming && parsedLatest.questions.length > 0;
  useEffect(() => { setAnswers({}); }, [latest?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, streamStatus]);

  const send = async (suggestedMessage?: string, answerOverride = answers) => {
    const freeText = (suggestedMessage ?? value).trim();
    const filledAnswers = needsAnswer ? parsedLatest.questions.flatMap((item, index) => answerOverride[index]?.trim() ? [`${item.question} ${answerOverride[index].trim()}`] : []) : [];
    const message = [...filledAnswers, freeText].filter(Boolean).join('\n');
    if (!message || isStreaming || disabled) return;

    const requestId = createClientRequestId();
    const userMessage: Required<TravelChatMessage> = { id: `user-${requestId}`, content: message, role: 'user' };
    const assistantMessageId = `assistant-${requestId}`;
    const requestHistory = [...messages, userMessage].slice(-50);
    setMessages(current => [...current, userMessage, { id: assistantMessageId, content: '', role: 'assistant' }]);
    setValue('');
    setIsStreaming(true);
    onStreamingChange(true);
    setStreamStatus('Подключаюсь к планировщику');

    try {
      await streamTravelChat({
        client_request_id: requestId,
        chat_history: requestHistory,
        current_graph: currentGraph,
      }, event => {
        if (event.type === 'assistant.delta') {
          setMessages(current => current.map(item => item.id === assistantMessageId ? { ...item, content: item.content + event.delta } : item));
        }
        if (event.type === 'status') setStreamStatus(event.message);
        if (event.type === 'graph.updated') onGraphUpdate(event.graph);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось получить ответ. Попробуйте ещё раз.';
      setMessages(current => current.map(item => item.id === assistantMessageId ? { ...item, content: message } : item));
    } finally {
      setIsStreaming(false);
      onStreamingChange(false);
      setStreamStatus(undefined);
    }
  };

  return (
    <Panel>
      <Messages>
        {messages.map(message => {
          const parsed = message.role === 'assistant' ? parseAssistantMessage(message.content) : undefined;
          const current = message.id === latest?.id;
          const body = parsed ? [parsed.message, ...(!current ? parsed.questions.map(item => item.question) : [])].filter(Boolean).join('\n') : message.content;
          if (current && isStreaming && message.role === 'assistant') return <Message $assistant key={message.id}><Typing>{streamStatus || 'AI готовит ответ'}<span>.</span><span>.</span><span>.</span></Typing></Message>;
          return body ? <Message $assistant={message.role === 'assistant'} $user={message.role === 'user'} key={message.id}>{body}</Message> : null;
        })}
        <div ref={messagesEndRef} />
      </Messages>
      {needsAnswer && <Clarification aria-labelledby="clarification-title" role="region">
        <ClarificationTitle id="clarification-title"><MessageCircleQuestion size={16} aria-hidden="true" /> Нужны уточнения</ClarificationTitle>
        <ClarificationHint>Выберите варианты или напишите свой ответ</ClarificationHint>
        <QuestionList>{parsedLatest.questions.map((item, index) => <Question key={`${index}-${item.question}`}>
          <label htmlFor={`clarification-${index}`}>{item.question}</label>
          <ClarificationActions>{item.options.map(option => <AnswerOption type="button" key={option} disabled={disabled} $selected={answers[index] === option} aria-pressed={answers[index] === option} onClick={() => { const next = { ...answers, [index]: option }; if (parsedLatest.questions.length === 1) void send('', next); else setAnswers(next); }}>{option}</AnswerOption>)}</ClarificationActions>
          <input id={`clarification-${index}`} value={answers[index] ?? ''} onChange={event => setAnswers(current => ({ ...current, [index]: event.target.value }))} placeholder="Свой ответ" />
        </Question>)}</QuestionList>
        <AnswerSubmit type="button" disabled={disabled || !Object.values(answers).some(answer => answer.trim())} onClick={() => void send('')}>Ответить</AnswerSubmit>
      </Clarification>}
      {!needsAnswer && <Suggestions>
        {!hasGraph && <Suggestion disabled={isStreaming} onClick={() => void send('Хочу в путешествие, но пока не знаю куда')}>Не знаю куда</Suggestion>}
        <Suggestion disabled={isStreaming} onClick={() => void send('Пока не знаю, предложи варианты')}>Не знаю</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Мне подойдёт любой город')}>Любой город</Suggestion>
        {hasGraph && <>
        <Suggestion disabled={isStreaming} onClick={() => void send('Добавь ещё один город в маршрут')}>Добавить город</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Измени даты поездки')}>Изменить даты</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Сделай маршрут подешевле')}>Подешевле</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Хочу маршрут без пересадок')}>Без пересадок</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Что посмотреть в городе? Предложи идеи и практические советы.')}>Что посмотреть</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Составь примерную программу поездки по дням с учётом времени в пути.')}>План по дням</Suggestion>
        </>}
      </Suggestions>}
      <Composer>
        <AttachButton aria-label="Прикрепить файл" size="s" variant="ghost"><Paperclip size={16} /></AttachButton>
        <TextInput aria-label={needsAnswer ? 'Ответ на уточнение' : 'Сообщение планировщику'} disabled={isStreaming || disabled} value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => event.key === 'Enter' && void send()} placeholder={needsAnswer ? 'Ваш ответ…' : 'Напишите сообщение…'} />
        <SendButton aria-label="Отправить сообщение" disabled={isStreaming || disabled} size="s" variant="accent" onClick={() => void send()}><ArrowUp size={17} /></SendButton>
      </Composer>
      <Disclaimer><Bot size={12} /> AI может ошибаться. Проверяйте важную информацию.</Disclaimer>
    </Panel>
  );
}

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

const Panel = styled.aside`
  display: flex;
  flex-direction: column;
  min-width: 270px;
  flex: 1;
  min-height: 0;
  padding: 18px 14px 14px;
  border-right: 1px solid #e5e9ef;
  background: #fff;
`;
const Messages = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  padding: 20px 0 16px;
  overflow-y: auto;
`;
const Message = styled.p<{ $assistant?: boolean; $user?: boolean }>`
  align-self: ${props => (props.$user ? 'flex-end' : 'flex-start')};
  max-width: 92%;
  margin: 0;
  padding: 10px 11px;
  border-radius: ${props => (props.$user ? '14px 14px 4px 14px' : '14px 14px 14px 4px')};
  color: ${props => (props.$user ? '#fff' : '#4c586a')};
  background: ${props => (props.$user ? 'linear-gradient(135deg, #ff6e30, #ff9740)' : '#f4f6f9')};
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;
const Suggestions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 0 13px;
`;
const Suggestion = styled(Chip)`
  &:disabled { opacity: .55; cursor: default; }
`;
const Clarification = styled.section`
  margin: 8px 0 12px;
  padding: 14px;
  border: 1px solid #b8d4ff;
  border-radius: 14px;
  background: #f0f6ff;
  color: #243650;
`;
const ClarificationTitle = styled.div`
  display: flex; align-items: center; gap: 7px;
  color: #0756c9; font-size: 13px; font-weight: 700;
`;
const ClarificationHint = styled.p`
  margin: 6px 0 12px; color: #596b84; font-size: 11px;
`;
const ClarificationActions = styled.div`
  display: flex; flex-wrap: wrap; gap: 6px;
`;
const QuestionList = styled.div`display: grid; gap: 12px; max-height: min(40vh, 360px); overflow-y: auto; padding: 2px 3px 2px 0;`;
const Question = styled.div`
  display: grid; gap: 7px;
  label { color: #243650; font-size: 13px; font-weight: 650; line-height: 1.35; }
  input { min-width: 0; width: 100%; padding: 8px 10px; border: 1px solid #c8d8ec; border-radius: 8px; background: white; color: #243650; font: inherit; font-size: 12px; }
  input:focus-visible { outline: 2px solid #146ff5; outline-offset: 1px; }
`;
const AnswerOption = styled.button<{ $selected: boolean }>`
  padding: 7px 10px; border: 1px solid ${props => props.$selected ? '#146ff5' : '#d4e0ef'}; border-radius: 8px; color: ${props => props.$selected ? '#0756c9' : '#42536b'}; background: ${props => props.$selected ? '#dcecff' : '#fff'}; font-size: 11px; font-weight: 650; cursor: pointer;
  &:focus-visible { outline: 2px solid #146ff5; outline-offset: 2px; }
  &:disabled { opacity: .5; cursor: not-allowed; }
`;
const AnswerSubmit = styled.button`
  margin-top: 12px; padding: 9px 14px; border: 0; border-radius: 8px; background: #146ff5; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
  &:disabled { opacity: .5; cursor: not-allowed; }
  &:focus-visible { outline: 2px solid #0756c9; outline-offset: 2px; }
`;
const Composer = styled.div`
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 8px;
  border: 1px solid #dfe5ed;
  border-radius: 13px;
`;
const AttachButton = styled(IconButton)`
  color: #8d98a9;
`;
const SendButton = styled(IconButton)`
  width: 27px;
  height: 27px;
  border-radius: 9px;
`;
const Typing = styled.span`
  span { display: inline-block; animation: pulse 1.1s infinite; }
  span:nth-child(2) { animation-delay: 120ms; }
  span:nth-child(3) { animation-delay: 240ms; }
  @keyframes pulse { 50% { opacity: .25; } }
`;
const Disclaimer = styled.p`
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 9px 0 0;
  color: #a0a9b7;
  font-size: 9px;
`;
