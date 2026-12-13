import type { Card } from './model';
import { cardImage, imageSourceLink } from './card-images';

export function parseCards(text: string, remaining = 100): Card[] {
  const source = text.replace(/^\uFEFF/, '');
  const field = /(?:"((?:[^"]|"")*)"|([^"\t\r\n]*))(\t|\r\n|\n|\r|$)/gy;
  const cards: Card[] = [];
  let row: string[] = [];
  let line = 1;

  while (field.lastIndex < source.length) {
    const match = field.exec(source);
    if (!match) throw new Error(`Проверьте кавычки в записи ${line}.`);
    const [, quoted, plain, separator] = match;
    row.push((quoted === undefined ? plain : quoted.replaceAll('""', '"')).trim());
    if (separator === '\t' && field.lastIndex < source.length) continue;
    if (separator === '\t') row.push('');
    if (row.length !== 1 || row[0]) {
      if (cards.length >= remaining) throw new Error('В наборе может быть не больше 100 карточек.');
      const [term, definition, imageUrl, termImageUrl, imageSourceUrl, termImageSourceUrl] = row;
      if (row.length > 6 || !term || !definition) {
        throw new Error(`В записи ${line} нужны термин и определение, разделённые табуляцией.`);
      }
      if (term.length > 500 || definition.length > 1000) {
        throw new Error(`Запись ${line} слишком длинная. Допустимо 500 символов для термина и 1000 для определения.`);
      }
      const image = cardImage(imageUrl);
      const termImage = cardImage(termImageUrl);
      if ((imageUrl && !image) || (termImageUrl && !termImage)) {
        throw new Error(`В записи ${line} нужна ссылка на изображение из поддерживаемого источника.`);
      }
      const imageSource = imageSourceLink(imageSourceUrl);
      const termImageSource = imageSourceLink(termImageSourceUrl);
      if ((imageSourceUrl && (!image || !imageSource)) || (termImageSourceUrl && (!termImage || !termImageSource))) {
        throw new Error(`Проверьте ссылки на источники изображений в записи ${line}.`);
      }
      cards.push({ term, definition, ...(image && { imageUrl: image.url }), ...(termImage && { termImageUrl: termImage.url }),
        ...(imageSource && { imageSource }), ...(termImageSource && { termImageSource }) });
    }
    row = [];
    line += 1;
  }

  if (!cards.length) throw new Error('Вставьте хотя бы одну карточку.');
  return cards;
}

export function serializeCards(cards: Card[]) {
  const escape = (value: string) => /["\t\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  return cards.map(({ term, definition, imageUrl, termImageUrl, imageSource, termImageSource }) => {
    const fields = [term, definition, imageUrl ?? '', termImageUrl ?? '', imageSource ?? '', termImageSource ?? ''];
    while (fields.length > 2 && !fields.at(-1)) fields.pop();
    return fields.map(escape).join('\t');
  }).join('\r\n');
}

export function exportCards(title: string, cards: Card[]) {
  const tsv = serializeCards(cards);
  const url = URL.createObjectURL(new Blob(['\uFEFF', tsv], { type: 'text/tab-separated-values;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.tsv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
