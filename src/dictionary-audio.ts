import { libraryClip } from './voice-library';

// An object URL owns the MP3 until revoked. Keep a small per-tab cache so
// replay, including at a different speed, starts in the click handler.
const recent = new Map<string, HTMLAudioElement>();

function release(audio: HTMLAudioElement) {
  audio.pause();
  URL.revokeObjectURL(audio.src);
  audio.removeAttribute('src');
  audio.load();
}

function remember(key: string, audio: HTMLAudioElement) {
  recent.set(key, audio);
  if (recent.size > 24) {
    const oldest = recent.keys().next().value!;
    release(recent.get(oldest)!);
    recent.delete(oldest);
  }
}

function play(audio: HTMLAudioElement, rate: number, signal: AbortSignal, playing: () => void) {
  return new Promise<void>((resolve, reject) => {
    let started = false;
    let done = false;
    let timer = setTimeout(() => finish(new Error('Audio timeout')), 7000);
    function finish(error?: unknown) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      audio.onplaying = audio.onended = audio.onerror = null;
      if (signal.aborted) audio.pause();
      if (error) reject(error);
      else resolve();
    }
    const cancel = () => finish();
    signal.addEventListener('abort', cancel, { once: true });
    audio.onplaying = () => {
      if (started || done) return;
      started = true;
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error('Playback timeout')), 15000);
      playing();
    };
    audio.onended = () => finish(started ? undefined : new Error('Empty recording'));
    audio.onerror = () => finish(new Error('Audio unavailable'));
    try {
      audio.defaultPlaybackRate = audio.playbackRate = rate;
      audio.play().catch(finish);
    } catch (error) { finish(error); }
  });
}

export async function playRecording(id: string, word: string, rate: number, signal: AbortSignal, playing: () => void) {
  if (signal.aborted) return;
  const key = id + ':' + word;
  let audio = recent.get(key);
  if (audio) {
    recent.delete(key);
    audio.currentTime = 0;
  } else {
    const clip = await libraryClip(id, word, signal);
    if (signal.aborted) return;
    if (!clip) throw new Error('Unknown recording');
    audio = new Audio();
    audio.src = URL.createObjectURL(clip);
  }
  try {
    await play(audio, rate, signal, playing);
    remember(key, audio);
  } catch (error) {
    // A browser may require an immediate retry in a fresh user gesture.
    if ((error as Error)?.name === 'NotAllowedError') remember(key, audio);
    else release(audio);
    throw error;
  }
}
