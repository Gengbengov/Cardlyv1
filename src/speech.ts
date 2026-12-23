import { playRecording } from './dictionary-audio';
import { spokenWord } from './english-words';

export type SpeechOptions = { rate: number };
export const defaultSpeech: SpeechOptions = { rate: 1 };
export const speechRates = [0.75, 1, 1.25];

export function readSpeechOptions(key: string): SpeechOptions {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}');
    return speechRates.includes(value.rate) ? { rate: value.rate } : defaultSpeech;
  } catch { return defaultSpeech; }
}

export type Playback = 'idle' | 'loading' | 'playing' | { error: string };
let active: AbortController | undefined;

export function stopSpeech() {
  active?.abort();
}

export function playSpeech(text: string, options: SpeechOptions, notify: (state: Playback) => void, libraryId: string | null) {
  const word = spokenWord(text, libraryId);
  if (!word || !libraryId) return () => {};
  stopSpeech();
  const controller = new AbortController();
  const { signal } = controller;
  active = controller;
  const stop = () => controller.abort();
  const playing = () => { if (!signal.aborted) notify('playing'); };
  signal.addEventListener('abort', () => {
    if (active === controller) active = undefined;
    notify('idle');
  }, { once: true });
  window.addEventListener('pagehide', stop, { signal });
  window.addEventListener('keydown', event => { if (event.key === 'Escape') stop(); }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, { signal });

  notify('loading');
  void playRecording(libraryId, word, options.rate, signal, playing).then(stop, error => {
    if (signal.aborted) return;
    notify({ error: error?.name === 'NotAllowedError'
      ? 'Браузер остановил запуск звука. Нажмите «Повторить».'
      : 'Не удалось воспроизвести запись. Проверьте подключение и попробуйте ещё раз.' });
  });
  return stop;
}
