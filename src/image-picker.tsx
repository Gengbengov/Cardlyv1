import { useEffect, useMemo, useRef, useState } from 'react';
import { cardImage, commonsFileFromLink, photoPath, uploadedPhotoId } from './card-images';
import { CardPicture, ImageSource } from './card-picture';
import { api, message } from './data';
import type { ImageFeatures, ImageSuggestion } from './model';
import { exampleImages } from './image-examples';
import { imageQuery, WikimediaError } from './commons-images';
import { searchImages } from './image-search';
import { sceneSuggestions } from './image-scenes';

type PickImage = (url: string, source?: string) => void;
type PhotoProps = {
  url?: string;
  uploading: boolean;
  onUploadingChange: (busy: boolean) => void;
  onPick: PickImage;
};

export default function ImagePicker({ term, context, label, contextLabel, imageAI, googleImages, photoUploads, onClose, ...photo }: PhotoProps & ImageFeatures & {
  term: string; context: string; label: string; contextLabel: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'search' | 'photo' | 'google' | 'link'>(photoUploads && uploadedPhotoId(photo.url) ? 'photo' : 'search');
  function onPick(url: string, source?: string) {
    photo.onPick(url, source);
    onClose();
  }
  return <section className="image-picker" aria-label={label}>
    <div className="image-picker-heading">
      <h3>{label}</h3>
      <button className="text-button" type="button" onClick={onClose}>{photo.uploading ? 'Отменить загрузку' : 'Закрыть'}</button>
    </div>
    <div className="image-picker-modes" role="group" aria-label="Как добавить изображение">
      <button type="button" aria-pressed={mode === 'search'} onClick={() => setMode('search')}>Поиск Cardly</button>
      {photoUploads && <button type="button" aria-pressed={mode === 'photo'} onClick={() => setMode('photo')}>Своё фото</button>}
      <button type="button" aria-pressed={mode === 'google'} onClick={() => setMode('google')}>Google Картинки</button>
      <button type="button" aria-pressed={mode === 'link'} onClick={() => setMode('link')}>По ссылке</button>
    </div>
    {mode === 'search' ? <ImageSearch term={term} context={context} contextLabel={contextLabel} imageAI={imageAI} onPick={onPick} />
      : mode === 'photo' ? <PhotoUpload {...photo} />
      : mode === 'google' ? <GoogleImageSearch term={term} enabled={googleImages} onPick={onPick} />
      : <ImageLink onPick={onPick} />}
  </section>;
}

type UploadedPhoto = { id: string; originalSize: number; size: number };

function photoSize(bytes: number) {
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' КБ';
  return (bytes / (1024 * 1024)).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' МБ';
}

function PhotoUpload({ url, uploading, onUploadingChange, onPick }: PhotoProps) {
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UploadedPhoto | null>(null);
  const current = uploadedPhotoId(url);

  useEffect(() => () => {
    if (request.current) {
      request.current.abort();
      onUploadingChange(false);
    }
  }, [onUploadingChange]);

  async function upload(file: File) {
    if (request.current) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Выберите файл JPEG, PNG или WebP.');
      return;
    }
    if (!file.size || file.size > 8 * 1024 * 1024) {
      setError(file.size ? 'Выберите фото до 8 МБ.' : 'Файл пуст. Выберите другое фото.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    onUploadingChange(true);
    setError('');
    try {
      const photo = await api<UploadedPhoto>('/images/upload', 'POST', file, controller.signal);
      if (controller.signal.aborted) return;
      setResult(photo);
      onPick(photoPath(photo.id));
    } catch (error) {
      if (!controller.signal.aborted) setError(message(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) onUploadingChange(false);
    }
  }

  return <div className="photo-upload">
    {current && url && <CardPicture key={url} url={url} />}
    <div className="photo-actions">
      <input type="file" ref={input} accept="image/jpeg,image/png,image/webp" hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void upload(file);
        }} />
      <button type="button" className="button primary" disabled={uploading} onClick={() => input.current?.click()}>
        <span className="image-slot-icon" aria-hidden="true" />
        {current ? 'Заменить фото' : 'Загрузить своё фото'}
      </button>
      <small className="muted">JPEG, PNG или WebP до 8 МБ и 24 Мп</small>
      <small className="muted">Фото увидят все, у кого есть доступ к набору.</small>
      <p role="status">{uploading ? 'Загружаем и сжимаем фото…'
        : !error && result && result.id === current && `Фото добавлено. ${photoSize(result.originalSize)} → ${photoSize(result.size)}`}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  </div>;
}

function GoogleImageSearch({ term, enabled, onPick }: {
  term: string; enabled?: boolean; onPick: (url: string, source?: string) => void;
}) {
  const [input, setInput] = useState<string | null>(null);
  const query = (input ?? term).slice(0, 120).trim();
  const [result, setResult] = useState<SearchState | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function find() {
    if (!enabled || pending || query.length < 2) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setResult(null);
    try {
      const { suggestions } = await api<{ suggestions: ImageSuggestion[] }>('/images/google', 'POST', { query }, controller.signal);
      if (!controller.signal.aborted) setResult({ key: query, suggestions });
    } catch (error) {
      if (!controller.signal.aborted) setResult({ key: query, error: message(error) });
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const current = result?.key === query ? result : null;
  return <>
    <label>Запрос в Google Картинках
      <input type="search" maxLength={120} value={input ?? term.slice(0, 120)} disabled={pending}
        onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void find();
        }} />
    </label>
    <div className="actions">
      {enabled && <button className="button primary" type="button" disabled={pending || query.length < 2}
        onClick={find}>{pending ? 'Ищем…' : 'Найти в Google'}</button>}
      {query.length > 0 && <a className="button secondary"
        href={`https://www.google.com/search?udm=2&q=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer">Открыть в Google</a>}
    </div>
    {current && 'error' in current && <p className="form-error" role="alert">{current.error}</p>}
    {current && 'suggestions' in current && (current.suggestions.length
      ? <ImageChoices suggestions={current.suggestions} onPick={onPick} />
      : <p className="muted" role="status">Не нашли подходящих миниатюр.</p>)}
  </>;
}

type SearchState = { key: string; suggestions: ImageSuggestion[] } | { key: string; error: string };

type PictogramSearch = typeof import('./pictogram-search').pictogramSuggestions;

function ImageChoices({ suggestions, onPick }: { suggestions: ImageSuggestion[]; onPick: PickImage }) {
  return <ul className="image-results">{suggestions.map(({ url, title, source }) => <li key={url}>
    <button type="button" onClick={() => onPick(url, source)} aria-label={`Выбрать: ${title}`}>
      <CardPicture url={url} /><span className="suggestion-title">{title}</span>
    </button>
    <ImageSource url={url} source={source} />
  </li>)}</ul>;
}

function ImageSearch({ term, context, contextLabel, imageAI, onPick }: {
  term: string; context: string; contextLabel: string; imageAI?: boolean; onPick: PickImage;
}) {
  const [custom, setCustom] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<PictogramSearch | null | undefined>(undefined);
  const [state, setState] = useState<SearchState | null>(null);
  const [requested, setRequested] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [generated, setGenerated] = useState<{ key: string; queries: string[] } | null>(null);
  const [aiError, setAiError] = useState('');
  const [thinking, setThinking] = useState(false);
  const aiRequest = useRef<AbortController>(null);
  const meaningsKey = JSON.stringify([term, context]);
  const scenes = generated?.key === meaningsKey ? generated.queries : sceneSuggestions(term);
  const input = (custom ?? term).slice(0, 120);
  const query = input.trim();
  const meaning = custom === null ? context.trim() : '';
  const key = JSON.stringify([query, meaning]);

  useEffect(() => {
    let active = true;
    import('./pictogram-search').then(({ pictogramSuggestions }) => {
      if (active) setCatalog(() => pictogramSuggestions);
    }).catch(() => { if (active) setCatalog(null); });
    return () => { active = false; };
  }, []);

  const local = useMemo(() => [
    ...exampleImages(query, meaning),
    ...(catalog?.(query, meaning) ?? []),
  ].slice(0, 6), [catalog, query, meaning]);
  const explicit = requested === key;
  const findOnline = query.length >= 2 && (explicit || (catalog !== undefined && local.length === 0));
  const requestKey = JSON.stringify([key, attempt]);
  const result = findOnline && state?.key === requestKey ? state : null;

  useEffect(() => {
    if (!findOnline) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const suggestions = await searchImages(query, request.signal, meaning);
        if (!request.signal.aborted) setState({ key: requestKey, suggestions });
      } catch (error) {
        if (!request.signal.aborted) {
          const description = error instanceof WikimediaError && error.status === 429
            ? 'Сервис временно ограничил поиск. Попробуйте чуть позже.'
            : 'Не удалось загрузить изображения из интернета.';
          setState({ key: requestKey, error: description });
        }
      }
    }, explicit ? 0 : 700);
    return () => { clearTimeout(timer); request.abort(); };
  }, [findOnline, explicit, query, meaning, requestKey]);

  useEffect(() => () => aiRequest.current?.abort(), []);

  async function generateScenes() {
    if (thinking || !term.trim()) return;
    const request = new AbortController();
    aiRequest.current = request;
    setThinking(true);
    setAiError('');
    try {
      const { queries } = await api<{ queries: string[] }>('/images/scenes', 'POST',
        { term: term.slice(0, 500), definition: context.slice(0, 500) }, request.signal);
      if (!request.signal.aborted) setGenerated({ key: meaningsKey, queries });
    } catch (error) {
      if (!request.signal.aborted) setAiError(message(error));
    } finally {
      if (!request.signal.aborted) setThinking(false);
    }
  }

  function requestPhotos() {
    setRequested(key);
    setAttempt(count => count + 1);
  }

  const alternate = context.trim().replace(/\s+/g, ' ').split(' ').slice(0, 6).join(' ').slice(0, 120);
  const identity = (url: string) => cardImage(url)?.source ?? url;
  const shown = new Set(local.map(({ url }) => identity(url)));
  const remote = result && 'suggestions' in result ? result.suggestions.filter(({ url }) => !shown.has(identity(url))) : [];
  return <>
    <label>Слово или описание
      <input type="search" maxLength={120} placeholder="Например, бег или бегун на старте" value={input}
        onChange={(event) => setCustom(event.target.value)} onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (query.length >= 2) requestPhotos();
        }} />
    </label>
    {local.length > 0 && <ImageChoices suggestions={local} onPick={onPick} />}
    <div className="image-search-context">
      {local.length > 0 && query.length >= 2 && <button type="button" className="button secondary"
        aria-expanded={findOnline} onClick={() => { if (findOnline) setRequested(''); else requestPhotos(); }}>
        {findOnline ? 'Скрыть фотографии' : 'Найти фотографии'}
      </button>}
      {scenes.map((scene) => <button key={scene} type="button" className="button secondary" aria-pressed={query === scene}
        onClick={() => setCustom(scene)}>{scene}</button>)}
      {alternate.length > 1 && imageQuery(alternate) !== imageQuery(query) && <button type="button"
        className="text-button" onClick={() => setCustom(alternate)}>Искать по {contextLabel}</button>}
      {custom !== null && <button type="button" className="text-button" onClick={() => setCustom(null)}>Вернуться к слову</button>}
      {imageAI && <button className="button secondary" type="button" disabled={thinking || !term.trim()}
        onClick={generateScenes} aria-describedby="image-ai-context">{thinking ? 'Подбираем сцену…' : 'Уточнить с ИИ'}</button>}
    </div>
    {imageAI && <small className="muted" id="image-ai-context">При запросе с ИИ термин и определение отправляются в OpenAI.</small>}
    {aiError && <p className="form-error" role="alert">{aiError}</p>}
    {remote.length > 0 && <>
      {local.length > 0 && <h4>Из интернета</h4>}
      <ImageChoices suggestions={remote} onPick={onPick} />
    </>}
    {query.length < 2 && local.length === 0 ? <p className="muted">Введите слово или описание сцены.</p>
      : catalog === undefined && !local.length ? <p className="muted" role="status">Открываем каталог…</p>
      : findOnline && !result ? <p className="muted" role="status">Ищем в интернете…</p>
      : result && 'error' in result ? <div className="image-search-context" role="status">
        <span className="muted">{result.error}</span>
        <button className="text-button" type="button" onClick={requestPhotos}>Повторить поиск</button>
      </div>
      : result && !remote.length && <p className="muted" role="status">{local.length
        ? 'Других изображений не нашлось.' : 'Изображений не нашлось. Попробуйте перевод или опишите сцену.'}</p>}
    {result && !remote.length && <a className="image-source"
      href={`https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=image&search=${encodeURIComponent(query)}`}
      target="_blank" rel="noreferrer">Открыть Wikimedia Commons</a>}
  </>;
}

function ImageLink({ onPick }: { onPick: (url: string) => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function add() {
    if (busy) return;
    const direct = cardImage(value);
    if (direct) {
      onPick(direct.url);
      return;
    }
    if (!commonsFileFromLink(value)) {
      setError('Вставьте ссылку на JPG, PNG или WebP с Wikimedia Commons.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const { image } = await api<{ image: ImageSuggestion }>(
        '/images/resolve?url=' + encodeURIComponent(value.trim()), 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) onPick(image.url);
    } catch (error) {
      if (!controller.signal.aborted) setError(message(error));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <>
    <label>Ссылка на изображение или страницу файла
      <input type="text" inputMode="url" maxLength={1200} placeholder="https://commons.wikimedia.org/wiki/File:…"
        value={value} disabled={busy} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void add();
        }} />
    </label>
    <button className="button primary" type="button" disabled={busy || !value.trim()} onClick={add}>
      {busy ? 'Проверяем…' : 'Проверить и добавить'}
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
}
