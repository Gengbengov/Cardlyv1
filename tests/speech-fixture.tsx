import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { ReactNode } from 'react';
import { SpeechSettings } from '../src/account';
import { SpeechProvider, SpokenText } from '../src/speech-controls';
import { Preview } from '../src/preview';
import { Study, StudyRun } from '../src/study';
import type { StudyPlan } from '../src/study';
import type { Card } from '../src/model';

export * from '../src/speech';
export * from '../src/english-words';

const full = 'heart-full-1234567890abcdef';
function render(content: ReactNode, libraryId: string | null = full, scope: string | null = null) {
  return renderToStaticMarkup(<SpeechProvider scope={scope} libraryId={libraryId}>{content}</SpeechProvider>);
}

export function renderSettings(libraryId: string | null = full, scope: string | null = null) {
  return render(<SpeechSettings />, libraryId, scope);
}

export function renderText(text: string, libraryId: string | null = full) {
  return render(<SpokenText text={text} strong />, libraryId);
}

export function renderPreview(card: Card) {
  return render(<Preview cards={[card]} />);
}

export function renderModes(cards: Card[], libraryId: string | null = full) {
  const deck = { cards, cardCount: cards.length, id: '1', title: 'Набор', description: '', revision: 1,
    cardsRevision: 1, canEdit: true, known: null, studiedTotal: null };
  return render(<Study deck={deck} context="" />, libraryId);
}

export function renderExercise(mode: StudyPlan['stages'][number], cards: Card[]) {
  return render(<StudyRun title="Набор" activityCards={cards}
    plan={{ title: 'Тренировка', stages: [mode] }} exit={() => {}} />);
}
