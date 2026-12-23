// Part of the v2 password format. The email is immutable for password
// accounts. The Worker adds a separate random salt for every stored hash.
export async function passwordKey(email: string, password: string) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Для входа по паролю откройте Cardly по HTTPS в современном браузере.');
  }
  const utf8 = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', utf8.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000,
    salt: utf8.encode('cardly:password:v2:' + email.trim().toLowerCase()),
  }, material, 256);
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
}
