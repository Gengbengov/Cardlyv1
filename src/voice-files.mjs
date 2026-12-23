export function isVoiceLibrary(id) {
  return typeof id === 'string' && /^heart-(course|full)-[0-9a-f]{16}$/.test(id);
}

// The courses get one MP3 per word. Other words share small groups to keep
// the complete collection under Cloudflare's free static asset count.
export const groupSize = 8;
export function clipPath(word, position) {
  if (position === -1) return 'words/w-' + encodeURIComponent(word) + '.mp3';
  return 'groups/' + word.slice(0, 2) + '-' + Math.floor(position / groupSize) + '.bin';
}

export function isMp3(bytes) {
  // render-voice.py writes 24 kHz mono MPEG-2 Layer III, 64 kbit/s CBR.
  // A partial download must never be reused as a finished recording.
  const frame = 192;
  if (bytes.length < 6 * frame || bytes.length > 65536 || bytes.length % frame) return false;
  for (let i = 0; i < bytes.length; i += frame) {
    if (bytes[i] !== 0xff || bytes[i + 1] !== 0xf3 || (bytes[i + 2] & 0xfe) !== 0x84 ||
        (bytes[i + 3] & 0xc0) !== 0xc0) return false;
  }
  return true;
}

// Each group is a list of [word, byte count] pairs, a newline and contiguous MP3s.
// Verify the exact word and every boundary. Never play a nearby word or SPA HTML.
export function unpack(bytes) {
  const end = bytes.indexOf(10);
  if (end < 1 || end > 4096 || bytes.length > 512 * 1024) throw new Error('Invalid audio group');
  const sizes = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
  if (!Array.isArray(sizes) || !sizes.length || sizes.length > groupSize) throw new Error('Missing audio entries');
  const clips = new Map();
  let start = end + 1;
  for (const [word, size] of sizes) {
    if (typeof word !== 'string' || clips.has(word) || !Number.isInteger(size) || size < 128 || size > 65536)
      throw new Error('Invalid audio entry');
    const clip = bytes.subarray(start, start + size);
    if (clip.length !== size || !isMp3(clip)) throw new Error('Invalid MP3');
    clips.set(word, clip);
    start += size;
  }
  if (start !== bytes.length) throw new Error('Unexpected audio length');
  return clips;
}
