const russian = new Intl.PluralRules('ru');

export function plural(count: number, one: string, few: string, many: string) {
  const form = russian.select(count);
  return form === 'one' ? one : form === 'few' ? few : many;
}
