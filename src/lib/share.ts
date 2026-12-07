import { deflate, inflate } from 'pako';

/**
 * Share links are `#p=<base64url(zlib(source))>`, the same shape mermaid.live
 * emits, so a link copied from there still opens here. `#d=` is the plain,
 * uncompressed form for short snippets and debugging.
 */

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeShare(text: string): string {
  return `#p=${toBase64Url(deflate(new TextEncoder().encode(text), { level: 9 }))}`;
}

/** Accepts the bare query string from `location.hash` (without the leading '#'). */
export function decodeShare(query: string): string | null {
  const params = new URLSearchParams(query);
  const compressed = params.get('p') ?? params.get('code');
  if (compressed !== null) {
    try {
      return inflate(fromBase64Url(compressed), { to: 'string' });
    } catch {
      return null;
    }
  }
  const plain = params.get('d') ?? params.get('text');
  if (plain !== null) {
    try {
      return decodeURIComponent(plain);
    } catch {
      return null;
    }
  }
  return null;
}
