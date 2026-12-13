import { cardImage } from './card-images';
import { cardColors } from './card-colors';
import { imageQuery } from './commons-images';
import type { ImageSuggestion } from './model';

const examples = [
  {
    terms: ['jealous', 'jelaus', 'jealousy', 'ревность', 'ревнивый', 'ревнивая', 'ревнивость', 'ревновать'],
    images: [['Ревность в паре', 'https://upload.wikimedia.org/wikipedia/commons/7/73/Jealousy.png']],
  },
  {
    terms: ['ice', 'ice cube', 'ice cubes', 'лед', 'лёд', 'кубики льда'],
    images: [['Кубики льда', '2/28/Icecubes.jpg/330px-Icecubes.jpg']],
  },
  {
    terms: ['jump', 'jumps', 'jumping', 'person jumping', 'прыгать', 'прыжок'],
    images: [
      ['Прыжок в походе', 'd/d8/Air_Jump.jpg/330px-Air_Jump.jpg'],
      ['Прыжок в воздухе', 'b/b4/Jumping.png/330px-Jumping.png'],
      ['Игра в чехарду', '6/61/A_Leapfrog_jump.jpg/330px-A_Leapfrog_jump.jpg'],
    ],
  },
  {
    terms: ['pen', 'pens', 'ballpoint pen', 'ручка', 'шариковая ручка'],
    images: [['Синяя шариковая ручка', 'f/f5/Blue_Ballpoint_Pen.jpg/330px-Blue_Ballpoint_Pen.jpg']],
  },
  {
    terms: ['apple', 'apples', 'red apple', 'яблоко', 'яблоки'],
    images: [
      ['Красное яблоко на белом фоне', '7/76/Red_apple.jpg/330px-Red_apple.jpg'],
      ['Красное яблоко', '2/24/Redapple.jpg/250px-Redapple.jpg'],
    ],
  },
  {
    terms: ['board', 'blackboard', 'chalkboard', 'classroom chalkboard', 'доска', 'школьная доска'],
    images: [
      ['Школьная доска', 'b/be/Chalkboard_at_school.jpg/330px-Chalkboard_at_school.jpg'],
      ['Доска для мела', '2/22/Blackboard.jpg/330px-Blackboard.jpg'],
    ],
  },
];

export function exampleImages(query: string, context = ''): ImageSuggestion[] {
  const phrase = imageQuery(query);
  const meaning = imageQuery(context);
  const colorPhrase = phrase.replace(/^(?:цвет) | (?:цвет|color|colour)$/g, '');
  const color = Object.entries(cardColors).find(([, { aliases }]) => aliases.includes(colorPhrase));
  if (color && (!meaning || color[1].aliases.some(alias => meaning.split(' ').includes(alias)))) {
    return [{ title: color[1].title, url: `/card-colors/${color[0]}.png` }];
  }
  const example = examples.find(({ terms }) => terms.includes(phrase) && (!meaning || terms.includes(meaning)));
  return example?.images.flatMap(([title, path]) => {
    const image = cardImage(path.startsWith('https://') ? path : 'https://thumb.wikimedia.org/wikipedia/commons/thumb/' + path);
    return image ? [{ title, url: image.url }] : [];
  }) ?? [];
}
