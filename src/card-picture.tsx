import { useState } from 'react';
import { cardImage, imageSourceLink } from './card-images';

export function CardPicture({ url, className = '' }: { url: string; className?: string }) {
  const [failed, setFailed] = useState('');
  const image = cardImage(url);
  if (!image) return null;
  return <span className={`card-picture ${className}`}>
    {failed === url ? <span className="picture-unavailable">Изображение недоступно</span>
      : <img src={image.url} alt={image.source ? 'Иллюстрация к карточке' : image.name} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onError={() => setFailed(url)} />}
  </span>;
}

export function ImageSource({ url, source }: { url: string; source?: string }) {
  const custom = imageSourceLink(source);
  const href = custom ?? cardImage(url)?.source;
  return href && <a className="image-source" href={href} target="_blank" rel="noreferrer">{custom ? 'Источник' : 'Источник и лицензия'}</a>;
}

export function CardImageControl({ id, label, url, open, onToggle, onRemove }: {
  id: string; label: string; url?: string; open: boolean; onToggle: () => void; onRemove: () => void;
}) {
  return <div className="card-image-control">
    <button id={id} type="button" className="image-slot" aria-expanded={open} data-attached={Boolean(url)}
      aria-label={`${url ? 'Заменить' : 'Добавить'} изображение: ${label}`} onClick={onToggle}>
      {url ? <CardPicture url={url} /> : <>
        <span className="image-slot-icon" aria-hidden="true" />
        <span>Изображение</span>
      </>}
    </button>
    {url && <button className="text-button image-remove" type="button" aria-label={`Убрать изображение: ${label}`}
      onClick={onRemove}>Убрать</button>}
  </div>;
}
