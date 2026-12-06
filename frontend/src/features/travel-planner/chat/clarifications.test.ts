import { expect, it } from 'vitest';
import { describeQuestion, formatDateAnswer, parseAssistantMessage } from './clarifications';

it('separates model prose from individual marked questions', () => {
  const result = parseAssistantMessage('Помогу спланировать поездку.\n[ВОПРОС] Откуда вы выезжаете?\n[ВОПРОС] Какие примерные даты поездки?\n[ВОПРОС] Какой тип отдыха интересен?');
  expect(result.message).toBe('Помогу спланировать поездку.');
  expect(result.questions.map(item => item.question)).toEqual(['Откуда вы выезжаете?', 'Какие примерные даты поездки?', 'Какой тип отдыха интересен?']);
  expect(result.questions[0]).toMatchObject({ kind: 'text', placeholder: 'Например, Москва' });
  expect(result.questions[0].options).not.toContain('Любой город');
  expect(result.questions[1].kind).toBe('date_range');
  expect(result.questions[2].options).toContain('Море');
});

it('distinguishes departure city, duration, and individual or paired dates', () => {
  expect(describeQuestion('Укажите город выезда').kind).toBe('text');
  expect(describeQuestion('Когда вы планируете отправиться?').kind).toBe('date');
  expect(describeQuestion('Какую дату начала поездки выбрать?').kind).toBe('date');
  expect(describeQuestion('Укажите город вылета').kind).toBe('text');
  expect(describeQuestion('Укажите даты заезда и выезда').dateLabels).toEqual(['Заезд', 'Выезд']);
  expect(describeQuestion('Когда вы отправитесь и вернетесь?').kind).toBe('date_range');
  expect(describeQuestion('Сколько дней вы планируете отдыхать?')).toMatchObject({ kind: 'text', options: ['3 дня', 'Неделю', '10 дней', 'Пока не знаю'] });
  expect(formatDateAnswer('2027-01-12', '2027-01-18')).toBe('с 2027-01-12 по 2027-01-18');
});

it('does not fabricate unrelated choices for unknown questions', () => {
  expect(describeQuestion('Какой авиакомпанией хотите лететь?').options).toEqual([]);
  expect(describeQuestion('Есть ли у вас дети?').options).toEqual(['Да', 'Нет', 'Пока не знаю']);
  expect(describeQuestion('Какую гостиницу предпочитаете?').options).toEqual([]);
  expect(describeQuestion('Какой тип жилья вам подходит?').options).toContain('Отель');
  expect(describeQuestion('Какое число пассажиров?').kind).toBe('text');
});

it('keeps older plain answers and extracts questions without hiding their introduction', () => {
  expect(parseAssistantMessage('Маршрут построен. Когда вы хотите поехать?')).toMatchObject({ message: 'Маршрут построен.', questions: [{ question: 'Когда вы хотите поехать?' }] });
  expect(parseAssistantMessage('Маршрут построен.').questions).toEqual([]);
});

it('handles a list of questions from an older response', () => {
  const result = parseAssistantMessage('Чтобы помочь, уточните:\n- откуда вы выезжаете\n- примерные даты поездки');
  expect(result.message).toBe('Чтобы помочь, уточните:');
  expect(result.questions).toHaveLength(2);
});

it('extracts question markers even when the model puts one mid-line', () => {
  const result = parseAssistantMessage('Уточните, пожалуйста: [ВОПРОС] Сколько ночей вы хотите провести в поездке?');
  expect(result.message).toBe('Уточните, пожалуйста:');
  expect(result.questions[0].question).toBe('Сколько ночей вы хотите провести в поездке?');
});
