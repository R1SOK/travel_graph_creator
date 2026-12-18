import { TravelIcon } from '@/features/travel-planner/vibe/TravelIcon';
import { Check, Pencil } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';
import type { TripVibe, VibeContent } from '@/domain/travel-graph/backendGraph';

type Props = {
  local: boolean;
  onOpen: (tab: 'ideas' | 'local') => void;
  vibe?: TripVibe;
  disabled?: boolean;
  onConfirm: () => void;
  onEdit: (content: VibeContent) => void;
};

export function VibeCard({ local, onOpen, vibe, disabled, onConfirm, onEdit }: Props) {
  const [editing, setEditing] = useState(false);
  const [summary, setSummary] = useState('');
  const [stated, setStated] = useState('');
  const [avoid, setAvoid] = useState('');
  const explore = (
    <>
      {local && vibe?.status !== 'confirmed' && (
        <button type="button" disabled={disabled} onClick={() => onOpen('ideas')}>
          Сравнить идеи поездки
        </button>
      )}
      <button type="button" disabled={disabled} onClick={() => onOpen(local ? 'local' : 'ideas')}>
        <TravelIcon size={14} /> {local ? 'Чем заняться на месте' : 'Сравнить идеи поездки'}
      </button>
    </>
  );
  if (!vibe?.summary && !editing)
    return (
      <Card aria-label="Настроение поездки">
        <Header>
          <span className="icon">
            <TravelIcon size={16} />
          </span>
          <div>
            <strong>Какой хочется эту поездку?</strong>
            <small>Расскажите о настроении и занятиях, которые вам нравятся</small>
          </div>
        </Header>
        <Actions>
          {explore}
          <button
            type="button"
            className="subtle"
            disabled={disabled}
            onClick={() => {
              setSummary('');
              setStated('');
              setAvoid('');
              setEditing(true);
            }}
          >
            Добавить настроение
          </button>
        </Actions>
      </Card>
    );
  const start = () => {
    if (!vibe) return;
    setSummary(vibe.summary);
    setStated((vibe.stated ?? []).join('\n'));
    setAvoid((vibe.avoid ?? []).join('\n'));
    setEditing(true);
  };
  const lines = (value: string) =>
    value
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  const invalidList = [stated, avoid].some(
    (value) => lines(value).length > 8 || lines(value).some((line) => line.length > 120),
  );
  return (
    <Card aria-label="Настроение поездки">
      <Header>
        <span className="icon">
          <TravelIcon size={16} />
        </span>
        <div>
          <strong>Вайб поездки</strong>
          <small>{vibe?.status === 'confirmed' ? 'Подтверждено вами' : 'Так мы поняли ваши пожелания'}</small>
        </div>
      </Header>
      {editing ? (
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            const value = summary.trim();
            if (!value || invalidList) return;
            onEdit({ summary: value, stated: lines(stated), inferred: [], avoid: lines(avoid) });
            setEditing(false);
          }}
        >
          <label>
            Какой вы хотите видеть поездку
            <textarea
              value={summary}
              maxLength={400}
              required
              onChange={(event) => setSummary(event.target.value)}
              rows={3}
            />
          </label>
          <label>
            Что вам нравится <small>Каждое пожелание с новой строки</small>
            <textarea
              value={stated}
              maxLength={1000}
              onChange={(event) => setStated(event.target.value)}
              rows={2}
              placeholder="Например, море и прогулки по старым городам"
            />
          </label>
          <label>
            Чего хотелось бы избежать <small>Каждое ограничение с новой строки</small>
            <textarea
              value={avoid}
              maxLength={1000}
              onChange={(event) => setAvoid(event.target.value)}
              rows={2}
              placeholder="Например, частых переездов"
            />
          </label>
          {invalidList && <Note role="alert">До 8 пунктов в каждом списке, не более 120 символов в пункте.</Note>}
          <Actions>
            <button type="submit" disabled={disabled || !summary.trim() || invalidList}>
              Сохранить
            </button>
            <button type="button" className="subtle" onClick={() => setEditing(false)}>
              Отмена
            </button>
          </Actions>
        </Form>
      ) : (
        <>
          <Summary>{vibe?.summary}</Summary>
          {!!vibe?.stated?.length && (
            <Tags aria-label="Ваши пожелания">
              {vibe?.stated.map((item, index) => (
                <span key={index}>{item}</span>
              ))}
            </Tags>
          )}
          {!!vibe?.inferred?.length && (
            <Note>
              <b>Предположили:</b> {vibe?.inferred.join(' · ')}
            </Note>
          )}
          {!!vibe?.avoid?.length && (
            <Note>
              <b>Избежать:</b> {vibe?.avoid.join(' · ')}
            </Note>
          )}
          {vibe?.sourceText && (
            <details>
              <summary>Ваши слова</summary>
              <p>{vibe.sourceText}</p>
            </details>
          )}
          <Actions>
            {explore}
            {vibe?.status !== 'confirmed' && (
              <button type="button" className="subtle" disabled={disabled} onClick={onConfirm}>
                <Check size={15} /> Похоже на то
              </button>
            )}
            <button type="button" className="subtle" disabled={disabled} onClick={start}>
              <Pencil size={14} /> Изменить
            </button>
          </Actions>
        </>
      )}
    </Card>
  );
}

const Card = styled.section`
  flex: 0 0 auto;
  margin: 4px 0 14px;
  padding: 16px;
  border: 1px solid #dce8f4;
  border-radius: 16px;
  color: #23374f;
  background: #f5f9fe;
  font-size: 13px;
  details {
    margin-top: 10px;
    color: #5b6e82;
  }
  summary {
    cursor: pointer;
  }
  details p {
    margin: 6px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
`;
const Header = styled.header`
  display: flex;
  gap: 10px;
  align-items: center;
  .icon {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 11px;
    color: #1466c9;
    background: #e2efff;
  }
  strong,
  small {
    display: block;
  }
  small {
    color: #60738a;
    font-size: 11px;
    margin-top: 1px;
  }
`;
const Summary = styled.p`
  font-size: 14px;
  line-height: 1.5;
  margin: 12px 0 0;
  overflow-wrap: anywhere;
`;
const Tags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
  span {
    background: white;
    border: 1px solid #e0eaf5;
    border-radius: 9px;
    padding: 4px 8px;
    overflow-wrap: anywhere;
  }
`;
const Note = styled.p`
  margin-top: 8px;
  color: #5b6e82;
  line-height: 1.45;
  overflow-wrap: anywhere;
  b {
    color: #344c65;
  }
`;
const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  button {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    min-height: 36px;
    border: 0;
    border-radius: 9px;
    padding: 8px 11px;
    background: linear-gradient(120deg, var(--theme-accent, #1767dc), var(--theme-accent-end, #1767dc));
    color: white;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  button.subtle {
    background: white;
    color: #245c9e;
    border: 1px solid #dce8f4;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  button:focus-visible {
    outline: 3px solid #76a9f6;
    outline-offset: 2px;
  }
`;
const Form = styled.form`
  display: grid;
  gap: 10px;
  margin-top: 12px;
  label {
    display: grid;
    gap: 4px;
    font-weight: 600;
  }
  label small {
    color: #60738a;
    font-size: 11px;
    font-weight: 400;
  }
  textarea {
    min-width: 0;
    width: 100%;
    padding: 9px;
    border: 1px solid #cbd9e8;
    border-radius: 9px;
    resize: vertical;
    color: #23374f;
    background: white;
    font: inherit;
    line-height: 1.45;
  }
  textarea:focus-visible {
    outline: 2px solid #76a9f6;
    outline-offset: 1px;
  }
`;
