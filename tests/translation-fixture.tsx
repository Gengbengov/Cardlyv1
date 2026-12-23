import { renderToStaticMarkup } from 'react-dom/server.edge';
import { Curriculum, Preparation, ResponseNote } from '../src/translation-practice';
import { topics, translationRound } from '../src/translations';

export * from '../src/translations';

export function preview() {
  const topic = topics[0];
  const prompts = translationRound(topic, 1);
  return {
    index: renderToStaticMarkup(<Curriculum progress={[{ series: 'present/1', score: 7 }]} />),
    intro: renderToStaticMarkup(<Preparation topic={topic} prompts={prompts} start={() => {}} />),
    note: renderToStaticMarkup(<ResponseNote prompt={prompts[0]} answer="I works at home"
      feedback={{ correct: false, assisted: false, revealed: false }} retry={false} />),
  };
}
