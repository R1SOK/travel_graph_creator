import type { TravelGraphPatch } from '@/domain/travel-graph/types';

export type TravelChatStreamEvent =
  | { type: 'assistant.delta'; text: string }
  | { type: 'graph.patch'; patch: TravelGraphPatch }
  | { type: 'done' }
  | { type: 'error'; message: string };

type WireEvent = {
  event: TravelChatStreamEvent['type'];
  data: Omit<TravelChatStreamEvent, 'type'>;
};

const encoder = new TextEncoder();

function wait(milliseconds: number) {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}

function getMockEvents(message: string): TravelChatStreamEvent[] {
  const normalized = message.toLowerCase();

  if (normalized.includes('мор') || normalized.includes('пхукет')) {
    return [
      { type: 'assistant.delta', text: 'Смещаю фокус на Пхукет: здесь больше пляжного отдыха и можно оставить прямой путь из Самары.' },
      { type: 'graph.patch', patch: { selectedRoute: 'phuket-only' } },
      { type: 'assistant.delta', text: ' Обновил цены и отели только для этой ветки.' },
      { type: 'done' },
    ];
  }

  if (normalized.includes('бангкок')) {
    return [
      { type: 'assistant.delta', text: 'Добавляю Бангкок перед Пхукетом: оставим 2–3 ночи в городе, а остальное время — у моря.' },
      { type: 'graph.patch', patch: { selectedRoute: 'bangkok-phuket' } },
      { type: 'assistant.delta', text: ' В графе появился внутренний перелёт и общий блок отелей на Пхукете.' },
      { type: 'done' },
    ];
  }

  if (normalized.includes('дешев') || normalized.includes('6 000')) {
    return [
      { type: 'assistant.delta', text: 'Ограничиваю отели бюджетом до 6 000 ₽ за ночь. Транспортные варианты не меняю.' },
      { type: 'graph.patch', patch: { hotelBudgetMax: 6000 } },
      { type: 'done' },
    ];
  }

  if (normalized.includes('без пересад')) {
    return [
      { type: 'assistant.delta', text: 'Оставил в фокусе прямые варианты. Если на выбранную дату их не будет в Tutu, граф покажет это как ограничение, а не как отсутствие маршрута.' },
      { type: 'done' },
    ];
  }

  return [
    { type: 'assistant.delta', text: 'Проверяю этот вариант и обновляю только затронутую часть графа.' },
    { type: 'done' },
  ];
}

function createMockResponse(message: string): Response {
  const events = getMockEvents(message);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const streamEvent of events) {
        await wait(streamEvent.type === 'assistant.delta' ? 360 : 140);
        const wireEvent: WireEvent = { event: streamEvent.type, data: { ...streamEvent, type: undefined } } as WireEvent;
        controller.enqueue(encoder.encode(`event: ${wireEvent.event}\ndata: ${JSON.stringify(wireEvent.data)}\n\n`));
      }
      controller.close();
    },
  });

  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
}

async function openTravelChatStream(message: string): Promise<Response> {
  if (import.meta.env.VITE_USE_MOCKS !== 'false') return createMockResponse(message);

  return fetch(`${import.meta.env.VITE_API_URL}/travel/chat/stream`, {
    method: 'POST',
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
}

function parseEvent(rawEvent: string): TravelChatStreamEvent | undefined {
  const eventName = rawEvent.match(/^event:\s*(.+)$/m)?.[1] as TravelChatStreamEvent['type'] | undefined;
  const rawData = rawEvent.match(/^data:\s*(.+)$/m)?.[1];
  if (!eventName || !rawData) return undefined;

  return { type: eventName, ...JSON.parse(rawData) } as TravelChatStreamEvent;
}

export async function streamTravelChat(
  message: string,
  onEvent: (event: TravelChatStreamEvent) => void,
): Promise<void> {
  const response = await openTravelChatStream(message);
  if (!response.ok || !response.body) throw new Error('Не удалось открыть поток ответа');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });

    const messages = buffer.split('\n\n');
    buffer = messages.pop() ?? '';
    for (const rawEvent of messages) {
      const event = parseEvent(rawEvent);
      if (event) onEvent(event);
    }

    if (done) break;
  }
}
