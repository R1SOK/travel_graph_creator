import { expect, it } from 'vitest';
import { parseAssistantMessage } from './clarifications';

it('separates model prose from individual marked questions', () => {
  const result = parseAssistantMessage('Помогу спланировать поездку.\n[ВОПРОС] Откуда вы выезжаете?\n[ВОПРОС] Какие примерные даты поездки?\n[ВОПРОС] Какой тип отдыха интересен?');
  expect(result.message).toBe('Помогу спланировать поездку.');
  expect(result.questions.map(item => item.question)).toEqual(['Откуда вы выезжаете?', 'Какие примерные даты поездки?', 'Какой тип отдыха интересен?']);
  expect(result.questions[0].options).toContain('Любой город');
  expect(result.questions[2].options).toContain('Море');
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
