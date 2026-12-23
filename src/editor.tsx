import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { SpeechButton } from './speech-controls';
import type { FormEvent } from 'react';
import { ApiError, api, message } from './data';
import { parseCards } from './card-transfer';
import { Icon } from './components';
import { draftKey, readDraft, storeDraft } from './drafts';
import type { DeckDraft } from './drafts';
import { guardNavigation } from './navigation';
import { CardImageControl } from './card-picture';
import { exampleCards } from './example';
import type { Card, Deck, ImageFeatures } from './model';
import './editor.css';

const ImagePicker = lazy(() => import('./image-picker'));

const cardSides = [
  { field: 'term', image: 'termImageUrl', source: 'termImageSource', label: 'Термин', heading: 'Изображение термина', context: 'определению' },
  { field: 'definition', image: 'imageUrl', source: 'imageSource', label: 'Определение', heading: 'Изображение определения', context: 'термину' },
] as const;

type FieldCard = Card & { key: string };
type EditorProps = {
  deck?: Deck; example?: boolean; context?: string; images: ImageFeatures; draftScope: string | null;
};
type EditorContent = { title: string; description: string; cards: FieldCard[] };
type ImageSelection = { key: string; index: number } | null;

const blankCard = (): FieldCard => ({ key: crypto.randomUUID(), term: '', definition: '' });
const hasContent = (card: Card) => Boolean(card.term.trim() || card.definition.trim() || card.imageUrl || card.termImageUrl);

function plainCard({ term, definition, imageUrl, termImageUrl, imageSource, termImageSource }: FieldCard): Card {
  return { term, definition, imageUrl, termImageUrl, imageSource, termImageSource };
}

function editorContent(deck?: Deck | DeckDraft, example = false): EditorContent {
  const cards = deck?.cards ?? (example ? exampleCards : []);
  return {
    title: deck?.title ?? (example ? 'Английские глаголы' : ''),
    description: deck?.description ?? (example ? 'Пять глаголов для первой тренировки.' : ''),
    cards: cards.length ? cards.map((card) => ({ ...card, key: crypto.randomUUID() })) : [blankCard()],
  };
}

export default function Editor(props: EditorProps) {
  const storageKey = draftKey(props.draftScope, props.deck?.id ?? (props.example ? 'example' : 'new'));
  const [version, setVersion] = useState(0);
  return <EditorForm key={version} {...props} storageKey={storageKey} reset={() => setVersion(version + 1)} />;
}

function EditorForm({ deck, example, context = '', images, storageKey, reset }: EditorProps & {
  storageKey: string | null; reset: () => void;
}) {
  const [draft] = useState(() => readDraft(storageKey));
  const stale = Boolean(deck && draft && draft.revision !== deck.revision);
  const original = stale ? undefined : deck;
  const [id] = useState(() => original?.id ?? (draft?.revision === null ? draft.id : crypto.randomUUID()));
  const [copyId] = useState(() => crypto.randomUUID());
  const [initial] = useState(() => editorContent(draft ?? deck, example));
  const [content, setContent] = useState(initial);
  const { title, description, cards } = content;
  const [pending, setPending] = useState<'save' | 'train' | 'copy' | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [imageCard, setImageCard] = useState<ImageSelection>(null);
  const [removed, setRemoved] = useState<{ card: FieldCard; index: number } | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const saved = useRef(false);
  const focusKey = useRef<string | null>(null);
  const back = deck ? '#/decks/' + deck.id + context : '#/';
  const dirty = Boolean(draft) || content !== initial;

  useEffect(() => {
    if (!dirty && !uploading && !pending) return;
    function persist() {
      if (saved.current || !dirty) return true;
      return storeDraft(storageKey, {
        id, revision: original?.revision ?? null, title, description, cards: cards.map(plainCard),
      });
    }
    const timer = setTimeout(() => setStorageFailed(!persist()), 300);
    const release = guardNavigation(() => {
      if (saved.current) return null;
      if (!persist()) return 'Черновик недоступен. Уйти со страницы и потерять правки?';
      if (uploading) return 'Загрузка фотографии прервётся. Уйти со страницы?';
      if (pending) return 'Набор ещё сохраняется. Уйти со страницы?';
      return null;
    });
    return () => { clearTimeout(timer); release(); };
  }, [cards, description, dirty, id, original, pending, storageKey, title, uploading]);

  useEffect(() => {
    if (focusKey.current) {
      document.getElementById('term-' + focusKey.current)?.focus();
      focusKey.current = null;
    }
  }, [cards]);

  const update = useCallback((key: string, patch: Partial<Card>) => {
    setContent((previous) => ({ ...previous, cards: previous.cards.map((card) =>
      card.key === key ? { ...card, ...patch } : card) }));
  }, []);

  const move = useCallback((index: number, step: number) => {
    setContent((previous) => {
      const cards = [...previous.cards];
      const target = index + step;
      [cards[index], cards[target]] = [cards[target], cards[index]];
      return { ...previous, cards };
    });
  }, []);

  const remove = useCallback((card: FieldCard, index: number) => {
    setRemoved({ card, index });
    setImageCard((current) => current?.key === card.key ? null : current);
    setContent((previous) => ({ ...previous, cards: previous.cards.filter((item) => item.key !== card.key) }));
  }, []);

  function discard() {
    if (!window.confirm('Отменить все несохранённые правки в этом наборе?')) return;
    saved.current = true;
    storeDraft(storageKey, null);
    reset();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || uploading) return;
    const form = event.currentTarget;
    if (!title.trim()) {
      setError('Введите название набора.');
      form.querySelector<HTMLInputElement>('[name="title"]')?.focus();
      return;
    }
    const filled = cards.filter(hasContent);
    const invalid = filled.find((card) => !card.term.trim() || !card.definition.trim());
    if (!filled.length || invalid) {
      const card = invalid ?? cards[0];
      setError('Заполните термин и определение в карточке ' + (cards.indexOf(card) + 1) + '.');
      document.getElementById((card.term.trim() ? 'definition-' : 'term-') + card.key)?.focus();
      return;
    }
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const value = submitter instanceof HTMLButtonElement ? submitter.value : '';
    const action = value === 'train' || value === 'copy' ? value : 'save';
    const editing = original && action !== 'copy';
    const saveId = action === 'copy' ? copyId : id;
    const submittedFrom = location.hash;
    setPending(action);
    setError('');
    try {
      await api(editing ? '/decks/' + saveId : '/decks', editing ? 'PUT' : 'POST', {
        id: saveId, title, description, revision: editing ? original.revision : undefined, cards: filled.map(plainCard),
      });
      if (location.hash === submittedFrom) {
        saved.current = true;
        storeDraft(storageKey, null);
        location.hash = '/decks/' + saveId + (action === 'train' ? '/study' : '') + (editing ? context : '');
      }
    } catch (error) {
      setConflict(error instanceof ApiError && (error.status === 409 || error.status === 404));
      setError(message(error));
      setPending(null);
    }
  }

  return <>
    <a className="back" href={back}>← {deck ? 'К набору' : 'Библиотека'}</a>
    <form onSubmit={save}>
      <header className="page-heading"><h1>{stale ? 'Копия набора' : deck ? 'Редактировать набор' : example ? 'Пример набора' : 'Новый набор'}</h1></header>
      {draft && <p className="draft-notice" role="status">{stale
        ? 'Набор изменился после создания черновика. Ваши правки откроются как отдельная копия при сохранении.'
        : 'Восстановили черновик из этой вкладки.'}</p>}
      <fieldset disabled={pending !== null} className="editor-fields">
        <label>Название<input name="title" required maxLength={120} value={title} placeholder="Например, английские глаголы"
          onChange={(event) => setContent({ ...content, title: event.target.value })} /></label>
        <label>Описание <span className="muted">(необязательно)</span><textarea rows={2} maxLength={500}
          value={description} onChange={(event) => setContent({ ...content, description: event.target.value })} /></label>
        <CardImport cards={cards} onImport={(cards) => setContent({ ...content, cards })} />
        <div className="section-bar editor-section"><h2>Карточки <span className="section-count">{cards.length} / 100</span></h2></div>
        <div className="editor-cards">{cards.map((card, index) => <EditorRow key={card.key}
          card={card} index={index} last={index === cards.length - 1}
          activeIndex={imageCard?.key === card.key ? imageCard.index : null} setImageCard={setImageCard}
          images={images} uploading={uploading} setUploading={setUploading}
          update={update} move={move} remove={remove} />)}</div>
        <button type="button" className="button secondary" disabled={cards.length >= 100}
          onClick={() => {
            const card = blankCard();
            focusKey.current = card.key;
            setContent({ ...content, cards: [...cards, card] });
          }}><Icon name="plus" /> Добавить карточку</button>
      </fieldset>
      <footer className="editor-submit">
        {removed && cards.length < 100 && <div className="undo-row" role="status">
          Карточка удалена
          <button type="button" className="text-button" disabled={pending !== null} onClick={() => {
            const next = [...cards];
            next.splice(removed.index, 0, removed.card);
            focusKey.current = removed.card.key;
            setContent({ ...content, cards: next });
            setRemoved(null);
          }}>Вернуть</button>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions">
          {dirty && <div className="draft-status">
            <small className={storageFailed ? 'form-error' : 'muted'}>{storageFailed
              ? 'Браузер не сохранил черновик.' : 'Черновик в этой вкладке'}</small>
            <button className="text-button" type="button" onClick={discard} disabled={pending !== null || uploading}>Сбросить правки</button>
          </div>}
          {conflict && <button className="button secondary" type="submit" value="copy" disabled={pending !== null || uploading}>
            {pending === 'copy' ? 'Сохраняем…' : 'Сохранить копию'}
          </button>}
          <button className="button secondary" type="submit" value="save" disabled={pending !== null || uploading}>
            {pending === 'save' ? 'Сохраняем…' : 'Сохранить'}
          </button>
          <button className="button primary" type="submit" value="train" disabled={pending !== null || uploading}>
            {pending === 'train' ? 'Сохраняем…' : 'Сохранить и тренироваться'}
          </button>
        </div>
      </footer>
    </form>
  </>;
}

const EditorRow = memo(function EditorRow({ card, index, last, activeIndex, setImageCard, images,
  uploading, setUploading, update, move, remove }: {
  card: FieldCard; index: number; last: boolean; activeIndex: number | null;
  setImageCard: (selection: ImageSelection) => void; images: ImageFeatures;
  uploading: boolean; setUploading: (value: boolean) => void; update: (key: string, patch: Partial<Card>) => void;
  move: (index: number, step: number) => void; remove: (card: FieldCard, index: number) => void;
}) {
  const active = activeIndex === null ? null : cardSides[activeIndex];
  function closePicker() {
    setImageCard(null);
    document.getElementById('image-' + card.key + '-' + activeIndex)?.focus();
  }
  return <fieldset className="editor-card">
    <legend>Карточка {index + 1}</legend>
    <div className="pair">
      {cardSides.map((side, sideIndex) => <div className="editor-card-side" key={side.field}>
        <div>
          <div className="editor-word-heading">
            <label htmlFor={side.field + '-' + card.key}>{side.label}</label>
            <SpeechButton text={card[side.field]} />
          </div>
          <textarea id={side.field + '-' + card.key} rows={2} required={hasContent(card)}
            maxLength={side.field === 'term' ? 500 : 1000} value={card[side.field]}
            onChange={(event) => update(card.key, { [side.field]: event.target.value })} />
        </div>
        <CardImageControl id={'image-' + card.key + '-' + sideIndex} label={side.label} url={card[side.image]}
          open={activeIndex === sideIndex} onToggle={() => setImageCard(activeIndex === sideIndex ? null : { key: card.key, index: sideIndex })}
          onRemove={() => {
            update(card.key, { [side.image]: undefined, [side.source]: undefined });
            if (activeIndex === sideIndex) closePicker();
          }} />
      </div>)}
    </div>
    {active && <Suspense fallback={<p role="status">Открываем подбор изображений…</p>}>
      <ImagePicker key={active.field} label={active.heading} term={card[active.field]} url={card[active.image]}
        uploading={uploading} onUploadingChange={setUploading}
        context={active.field === 'term' ? card.definition : card.term} contextLabel={active.context}
        {...images} onClose={closePicker}
        onPick={(url, source) => update(card.key, { [active.image]: url, [active.source]: source })} />
    </Suspense>}
    {(!last || index > 0) && <div className="row-tools">
      <button className="icon-button" type="button" aria-label={'Переместить карточку ' + (index + 1) + ' вверх'}
        title="Выше" disabled={index === 0} onClick={() => move(index, -1)}><Icon name="up" /></button>
      <button className="icon-button" type="button" aria-label={'Переместить карточку ' + (index + 1) + ' вниз'}
        title="Ниже" disabled={last} onClick={() => move(index, 1)}><Icon name="down" /></button>
      <button className="icon-button delete-row" type="button" aria-label={'Удалить карточку ' + (index + 1)}
        title="Удалить карточку" onClick={() => remove(card, index)}><Icon name="trash" /></button>
    </div>}
  </fieldset>;
});

function CardImport({ cards, onImport }: { cards: FieldCard[]; onImport: (cards: FieldCard[]) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [reading, setReading] = useState(false);

  function importCards() {
    setError('');
    setStatus('');
    try {
      const existing = cards.filter(hasContent);
      const imported = parseCards(text, 100 - existing.length);
      onImport([...existing, ...imported.map((card) => ({ ...card, key: crypto.randomUUID() }))]);
      setText('');
      setStatus(`Добавлено карточек: ${imported.length}.`);
    } catch (error) {
      setError(message(error));
    }
  }

  async function readFile(file: File) {
    setError('');
    setStatus('');
    if (file.size > 1_000_000) {
      setError('Выберите TSV-файл размером до 1 МБ.');
      return;
    }
    setReading(true);
    try {
      setText(await file.text());
    } catch {
      setError('Не удалось прочитать файл.');
    } finally {
      setReading(false);
    }
  }

  return <details className="surface card-import">
    <summary>Импортировать карточки</summary>
    <p className="muted">Вставьте из таблицы термин и определение или откройте TSV-файл. Ссылки на иллюстрации и источники можно переносить через экспорт TSV.</p>
    <label>Файл TSV<input type="file" accept=".tsv,.txt,text/tab-separated-values" disabled={reading}
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void readFile(file);
      }} /></label>
    <label>Термины и определения<textarea rows={4} value={text} disabled={reading} onChange={(event) => setText(event.target.value)} /></label>
    <button className="button secondary" type="button" disabled={reading || !text.trim()} onClick={importCards}>Добавить из списка</button>
    {status && <p className="action-status" role="status">{status}</p>}
    {error && <p className="form-error action-status" role="alert">{error}</p>}
  </details>;
}
