import { ArrowUp, Bot, Paperclip, Sparkles } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';

import { Chip } from '@/shared/ui/Chip';
import { IconButton } from '@/shared/ui/IconButton';
import { TextInput } from '@/shared/ui/TextInput';
import { isBackendTravelGraph, type BackendTravelGraph } from '@/domain/travel-graph/backendGraph';

import { streamTravelChat, type TravelChatMessage } from './api/travelChatStream';

type ChatPanelProps = {
  currentGraph: BackendTravelGraph | Record<string, unknown>;
  onGraphUpdate: (graph: unknown) => void;
};

const initialMessages: Required<TravelChatMessage>[] = [
  { id: 'greeting', role: 'assistant', content: 'Привет! Куда и когда вы хотите отправиться?' },
];

export function ChatPanel({ currentGraph, onGraphUpdate }: ChatPanelProps) {
  const [value, setValue] = useState('');
  const [messages, setMessages] = useState(initialMessages);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>();
  const hasGraph = isBackendTravelGraph(currentGraph);

  const send = async (suggestedMessage?: string) => {
    const message = (suggestedMessage ?? value).trim();
    if (!message || isStreaming) return;

    const requestId = createClientRequestId();
    const userMessage: Required<TravelChatMessage> = { id: `user-${requestId}`, content: message, role: 'user' };
    const assistantMessageId = `assistant-${requestId}`;
    const requestHistory = [...messages, userMessage].slice(-50);
    setMessages(current => [...current, userMessage, { id: assistantMessageId, content: '', role: 'assistant' }]);
    setValue('');
    setIsStreaming(true);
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
      setStreamStatus(undefined);
    }
  };

  return (
    <Panel>
      <Brand>
        <BrandMark><Sparkles size={17} fill="currentColor" /></BrandMark>
        <span>Путешественник AI</span>
        <Beta>beta</Beta>
      </Brand>
      <Messages>
        {messages.map(message => <Message $assistant={message.role === 'assistant'} $user={message.role === 'user'} key={message.id}>{message.content || <Typing>{streamStatus || 'AI обновляет граф'}<span>.</span><span>.</span><span>.</span></Typing>}</Message>)}
      </Messages>
      {hasGraph && <Suggestions>
        <Suggestion disabled={isStreaming} onClick={() => void send('Добавь ещё один город в маршрут')}>Добавить город</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Измени даты поездки')}>Изменить даты</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Сделай маршрут подешевле')}>Подешевле</Suggestion>
        <Suggestion disabled={isStreaming} onClick={() => void send('Хочу маршрут без пересадок')}>Без пересадок</Suggestion>
      </Suggestions>}
      <Composer>
        <AttachButton aria-label="Прикрепить файл" size="s" variant="ghost"><Paperclip size={16} /></AttachButton>
        <TextInput disabled={isStreaming} value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => event.key === 'Enter' && void send()} placeholder="Напишите сообщение…" />
        <SendButton aria-label="Отправить сообщение" disabled={isStreaming} size="s" variant="accent" onClick={() => void send()}><ArrowUp size={17} /></SendButton>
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
  height: 100%;
  padding: 18px 14px 14px;
  border-right: 1px solid #e5e9ef;
  background: #fff;
`;
const Brand = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: #202838;
  font-size: 14px;
  font-weight: 780;
`;
const BrandMark = styled.span`
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 10px;
  color: #fff;
  background: linear-gradient(135deg, #ff5f31, #ff8e2c 48%, #146ff5 49%);
`;
const Beta = styled.span`
  padding: 2px 4px;
  border-radius: 4px;
  color: #7a8699;
  background: #f2f5f8;
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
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
