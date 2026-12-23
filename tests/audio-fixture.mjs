// Structurally valid frames with a distinguishable payload for player and pack tests.
export function clipBytes(mark = 0) {
  const data = new Uint8Array(8 * 192).fill(mark);
  for (let i = 0; i < data.length; i += 192) data.set([0xff, 0xf3, 0x84, 0xc4], i);
  return data;
}
