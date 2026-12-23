import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './components';
import { englishWord, spokenWord } from './english-words';
import { defaultSpeech, playSpeech, readSpeechOptions, stopSpeech } from './speech';
import type { Playback, SpeechOptions } from './speech';
import './speech.css';

const SpeechContext = createContext({
  options: defaultSpeech,
  libraryId: null as string | null,
  save: (_options: SpeechOptions): boolean => false,
});

export function SpeechProvider({ scope, libraryId = null, children }: {
  scope: string | null; libraryId?: string | null; children: ReactNode;
}) {
  const key = scope && 'cardly:speech:' + scope;
  const [options, setOptions] = useState(() => key ? readSpeechOptions(key) : defaultSpeech);

  function save(next: SpeechOptions) {
    stopSpeech();
    setOptions(next);
    if (!key) return false;
    try {
      localStorage.setItem(key, JSON.stringify(next));
      return true;
    } catch { return false; }
  }

  return <SpeechContext.Provider value={{ options, libraryId, save }}>{children}</SpeechContext.Provider>;
}

export function useSpeechOptions() {
  return useContext(SpeechContext);
}

type ButtonProps = { text: string; dictation?: 'question' | 'answer'; skipUnheard?: () => void };

export function SpeechButton(props: ButtonProps) {
  const { libraryId } = useSpeechOptions();
  return spokenWord(props.text, libraryId) ? <Player key={props.text} {...props} /> : null;
}

function Player({ text, dictation, skipUnheard }: ButtonProps) {
  const { options, libraryId } = useSpeechOptions();
  const [state, setState] = useState<Playback>('idle');
  const stop = useRef<() => void>(undefined);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => () => stop.current?.(), []);

  const active = state === 'loading' || state === 'playing';
  const failure = typeof state === 'object' && 'error' in state ? state : null;
  const action = active ? 'Остановить озвучку' : dictation ? 'Прослушать слово'
    : 'Прослушать «' + text.trim() + '»';
  function play() {
    stop.current = playSpeech(text, { ...options, rate: dictation ? options.rate * 0.85 : options.rate }, setState, libraryId);
  }

  return <>
    <button ref={button} type="button" title={action} aria-label={action}
      className={dictation ? 'speech-button button secondary' : 'speech-button'}
      data-state={active ? state : failure ? 'error' : 'idle'}
      onClick={() => active ? stop.current?.() : play()}>
      <Icon name={active ? 'stop' : 'speaker'} />
      {dictation && action}
    </button>
    {failure && createPortal(
      <div className="speech-message">
        <div role="alert">{failure.error}</div>
        <div className="actions">
          <button type="button" className="button secondary" onClick={() => {
            button.current?.focus({ preventScroll: true });
            play();
          }}>Повторить</button>
          {dictation === 'question' && skipUnheard && <button type="button" className="button secondary"
            onClick={skipUnheard}>Пропустить без оценки</button>}
        </div>
        <button type="button" aria-label="Закрыть сообщение" className="icon-button" onClick={() => {
          stop.current?.();
          button.current?.focus({ preventScroll: true });
        }}><Icon name="close" /></button>
      </div>, button.current?.closest('dialog[open]') ?? document.body)}
  </>;
}

export function SpokenText({ text, strong, lang }: { text: string; strong?: boolean; lang?: 'en' }) {
  const { libraryId } = useSpeechOptions();
  const eligible = spokenWord(text, libraryId);
  const Tag = strong ? 'strong' : 'span';
  const content = <Tag lang={eligible || englishWord(text) ? 'en' : lang}>{text}</Tag>;
  return eligible ? <span className="spoken-text">{content}<Player key={text} text={text} /></span> : content;
}
