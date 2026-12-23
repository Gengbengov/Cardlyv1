import { lazy, Suspense, useState } from 'react';
import { Icon } from './components';
import { SpokenText } from './speech-controls';
import { useBasket } from './word-basket';
import { sentenceLevel } from './word-practice';
import type { SentenceLevel } from './word-practice';

const WordDialog = lazy(() => import('./word-dialog'));

export default function Basket() {
  const { words, remove, clear } = useBasket();
  const [selected, setSelected] = useState<{ level: SentenceLevel; term: string } | null>(null);

  function clearBasket() {
    if (window.confirm('Удалить все слова из корзины?')) clear();
  }

  return <section className="basket-page">
    <header className="page-heading">
      <div>
        <h1>Корзина слов</h1>
        <p>{words.length ? 'Сохранено ' + words.length + ' ' + (words.length === 1 ? 'слово' : words.length < 5 ? 'слова' : 'слов') + '. Незнакомые слова собраны в одном месте.' : 'Незнакомые слова, которые вы отметили в списках курса.'}</p>
      </div>
      {words.length > 0 && <button type="button" className="button secondary" onClick={clearBasket}>
        <Icon name="trash" />Очистить
      </button>}
    </header>
    {words.length ? <ul className="surface basket-list" aria-label="Сохранённые слова">
      {words.map(word => {
        const level = word.level && sentenceLevel(word.level) ? word.level : undefined;
        return <li key={word.term}>
          <div><SpokenText text={word.term} strong lang="en" /></div>
          <span>{word.definition || 'Перевод не указан'}</span>
          <div className="basket-actions">
            {level && <button type="button" className="word-examples" aria-haspopup="dialog"
              aria-label={'Примеры со словом ' + word.term}
              onClick={() => setSelected({ term: word.term, level })}>Примеры</button>}
            <button type="button" className="icon-button basket-remove"
              aria-label={'Убрать «' + word.term + '» из корзины'} title="Убрать из корзины"
              onClick={() => remove(word.term)}><Icon name="trash" /></button>
          </div>
        </li>;
      })}
    </ul> : <div className="empty-state">
      <Icon name="basket" />
      <strong>Корзина пока пуста</strong>
      <p>Нажмите на значок корзины рядом со словом в списках курса — оно сохранится здесь.</p>
      <a href="#/learning-path">Перейти в Learning Path</a>
    </div>}
    {selected && <Suspense fallback={<p role="status">Загружаем примеры…</p>}>
      <WordDialog {...selected} close={() => setSelected(null)} />
    </Suspense>}
  </section>;
}
