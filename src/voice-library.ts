import { wordPosition } from './english-words';
import { clipPath, isMp3, isVoiceLibrary, unpack } from './voice-files.mjs';

// Resolve one word from the embedded dictionary. No voice model, manifest
// or synthesis API is loaded by the browser.
export async function libraryClip(id: string, word: string, signal: AbortSignal) {
  if (!isVoiceLibrary(id) || signal.aborted) return;
  const position = wordPosition(word);
  if (position === undefined || (position !== -1 && id.startsWith('heart-course-'))) return;
  const response = await fetch('/voices/' + id + '/' + clipPath(word, position), {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
  });
  if (!response.ok) throw new Error('Recording unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (signal.aborted) return;
  const clip = position === -1 ? bytes : unpack(bytes).get(word);
  if (!clip || !isMp3(clip)) throw new Error('Invalid recording');
  return new Blob([clip], { type: 'audio/mpeg' });
}
