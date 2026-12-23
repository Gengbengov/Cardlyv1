import { renderToStaticMarkup } from 'react-dom/server.edge';
import { ProgressOverview } from '../src/progress';
import { ReviewBatch } from '../src/review-study';
import type { Progress, ReviewPage } from '../src/review';
import { SpeechProvider } from '../src/speech-controls';

export * from '../src/progress-data';
export * from '../src/review';
export { dictationCards } from '../src/english-words';
export { reviewAnswers } from '../src/review-study';
export { summarize, withAlternativeTerms } from '../src/study-answers';

export function renderProgress(progress: Progress) {
  return renderToStaticMarkup(<ProgressOverview progress={progress} />);
}

export function renderBatch(page: ReviewPage) {
  return renderToStaticMarkup(<SpeechProvider scope={null} libraryId="heart-course-1234567890abcdef">
    <ReviewBatch page={page} id="demo" nextBatch={() => {}} />
  </SpeechProvider>);
}
