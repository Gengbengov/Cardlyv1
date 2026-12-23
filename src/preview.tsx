import { useState } from 'react';
import { SpeechButton } from './speech-controls';
import { Icon } from './components';
import type { Card } from './model';

export function Preview({ cards }: { cards: Pick<Card, 'term' | 'definition'>[] }) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const { term, definition } = cards[index];
  const text = flipped ? definition : term;

  function move(step: number) {
    setIndex((index + step + cards.length) % cards.length);
    setFlipped(false);
  }

  return <div className="preview">
    <div className="paper-stack">
      <button className="paper-demo" type="button" data-flipped={flipped} onClick={() => setFlipped(!flipped)}>
        <span className="paper-label">
          {flipped ? 'Определение' : 'Термин'}
          {cards.length > 1 && <span>{index + 1} / {cards.length}</span>}
        </span>
        <strong aria-live="polite" title={text} data-long={text.length > 12}>{text}</strong>
        <span className="paper-action"><Icon name="flip" />{flipped ? 'Показать термин' : 'Показать ответ'}</span>
      </button>
      <SpeechButton key={index + '-' + flipped} text={text} />
    </div>
    {cards.length > 1 && <div className="preview-nav">
      <button type="button" aria-label="Предыдущая карточка" onClick={() => move(-1)}><Icon name="left" /></button>
      <span className="preview-dots" aria-hidden="true">{cards.map((_, i) => <i key={i} data-current={i === index} />)}</span>
      <button type="button" aria-label="Следующая карточка" onClick={() => move(1)}><Icon name="right" /></button>
    </div>}
  </div>;
}
