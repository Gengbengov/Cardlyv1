export function isVoiceLibrary(id: unknown): id is string;
export const groupSize: number;
export function clipPath(word: string, position: number): string;
export function isMp3(bytes: Uint8Array): boolean;
export function unpack(bytes: Uint8Array): Map<string, Uint8Array<ArrayBuffer>>;
