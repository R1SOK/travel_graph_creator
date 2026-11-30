export type Clarification = { question: string; options: string[] };

export function parseAssistantMessage(content: string): { message: string; questions: Clarification[] } {
  const lines = content.split('\n');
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
  return { message: text, questions: questions.map(question => ({ question, options: optionsForQuestion(question) })) };
}

function optionsForQuestion(question: string): string[] {
  const value = question.toLocaleLowerCase('ru-RU');
  if (/дат|когда|период|заезд|выезд/.test(value)) return ['Даты гибкие', 'Не знаю'];
  if (/откуда|вылет|город отправлен/.test(value)) return ['Не знаю', 'Любой город'];
  if (/направлен|куда|город назначения/.test(value)) return ['Любой город', 'Не знаю'];
  if (/тип отдыха|интерес|море|гор[ыа]|экскурси/.test(value)) return ['Море', 'Горы', 'Города', 'Природа', 'Любые'];
  if (/взросл|путешественник|гост|человек|сколько едет/.test(value)) return ['1 взрослый', '2 взрослых', 'Не знаю'];
  if (/бюджет|стоимост/.test(value)) return ['Без ограничений', 'Не знаю'];
  return ['Не знаю', 'Без предпочтений'];
}
