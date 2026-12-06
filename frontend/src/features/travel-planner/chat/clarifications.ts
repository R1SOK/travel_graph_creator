export type Clarification = {
  question: string;
  options: string[];
  kind: 'text' | 'date' | 'date_range';
  placeholder?: string;
  dateLabels?: [string, string];
};

export function parseAssistantMessage(content: string): { message: string; questions: Clarification[] } {
  const lines = content.replace(/\s*\[ВОПРОС\]\s*/gi, '\n[ВОПРОС] ').split('\n');
  const tagged = lines.filter(line => /^\s*\[ВОПРОС\]\s*/i.test(line));
  let text = content;
  let questions: string[] = [];
  if (tagged.length) {
    questions = tagged.map(line => line.replace(/^\s*\[ВОПРОС\]\s*/i, '').trim()).filter(Boolean);
    text = lines.filter(line => !/^\s*\[ВОПРОС\]\s*/i.test(line)).join('\n').trim();
  } else {
    // Older saved chats and models that omit the marker still keep statements out of the question box.
    const list = lines.filter(line => /^\s*(?:[-•]|\d+[.)])\s+/.test(line));
    if (list.length && /[:?]\s*$/.test(lines.find(line => line.trim()) ?? '')) {
      questions = list.map(line => line.replace(/^\s*(?:[-•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
      text = lines.filter(line => !list.includes(line)).join('\n').trim();
    } else {
      const parts = content.match(/[^.!?\n]+[.!?]?/g) ?? [];
      questions = parts.filter(part => part.trim().endsWith('?')).map(part => part.trim());
      text = parts.filter(part => !part.trim().endsWith('?')).join('').trim();
    }
  }
  return { message: text, questions: questions.map(describeQuestion) };
}

export function describeQuestion(question: string): Clarification {
  const value = question.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
  const result = (options: string[], placeholder?: string): Clarification => ({ question, kind: 'text', options, placeholder });
  if (/сколько.{0,30}(?:дн|ноч)|на сколько (?:дн|ноч)|продолжительност/.test(value)) {
    return result(['3 дня', 'Неделю', '10 дней', 'Пока не знаю']);
  }
  const asksDate = /дат[а-я]*|когда|период|сроки поездк|заезд|числ[ао](?!\s+(?:человек|взросл|пассажир|гост))|месяц/.test(value);
  if (asksDate) {
    const isRange = /даты|период|сроки|зае(?:зд|ха).{0,35}вые(?:зд|ха)|(?:туда|начал).{0,35}(?:обратно|конец)|отправ.{0,45}верн/.test(value);
    return { question, kind: isRange ? 'date_range' : 'date', options: ['Даты гибкие', 'Пока не знаю'],
      ...(isRange ? { dateLabels: /зае(?:зд|ха)|проживан/.test(value) ? ['Заезд', 'Выезд'] : ['Начало поездки', 'Возвращение'] } : {}) };
  }
  if (/^(?:есть ли|нуж(?:ен|на|но|ны) ли|будут ли|планируете ли|хотите ли|важн(?:о|а|ы)? ли)(?:\s|\?|$)/.test(value)) return result(['Да', 'Нет', 'Пока не знаю']);
  if (/пересад/.test(value)) return result(['Только прямые', 'Пересадки допустимы', 'Не важно']);
  if (/откуда|город (?:отправлен|выезд|вылет)|из какого города|место отправлен/.test(value)) return result(['Пока не знаю'], 'Например, Москва');
  if (/куда|направлен|город (?:назначен|прилета)|стран[ауые]|выбрать город/.test(value)) return result(['Предложите варианты', 'Пока не знаю'], 'Например, Казань');
  if (/бюджет|стоимост|сколько.{0,20}(?:потрат|денег)/.test(value)) return result(['Экономно', 'Средний бюджет', 'Без ограничений'], 'Например, до 80 000 ₽');
  if (/сколько.{0,25}дет|возраст.{0,15}дет/.test(value)) return result([], 'Например, двое детей: 5 и 8 лет');
  if (/взросл|путешественник|гостей|гостя|пассажир|человек|сколько.{0,15}(?:едет|поедет|человек)/.test(value)) return result(['1 взрослый', '2 взрослых', 'Семья с детьми']);
  if (/тип отдыха|вид отдыха|предпочтен.{0,20}отдых|море или горы/.test(value)) return result(['Море', 'Горы', 'Города', 'Природа']);
  if (/жиль|(?:тип|вид).{0,25}(?:отел|гостиниц|проживан)|(?:отел|апартамент).{0,25}или.{0,25}(?:отел|апартамент|гостев)/.test(value)) return result(['Отель', 'Апартаменты', 'Гостевой дом', 'Не важно']);
  if (/гостиниц|отел|апартамент/.test(value)) return result([], 'Например, название отеля');
  if (/транспорт|добратьс|чем поед|самолет или поезд/.test(value)) return result(['Самолёт', 'Поезд', 'Автобус', 'Любой вариант']);
  return result([]);
}

export function formatDateAnswer(start?: string, end?: string): string {
  if (start && end) return `с ${start} по ${end}`;
  if (start) return start;
  return end ? `до ${end}` : '';
}
