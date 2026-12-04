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

export function decodeShare(hash: string): string | null {
  const compressed = /[#&](?:p|code)=([A-Za-z0-9_\-]+)/.exec(hash);
  if (compressed) {
    try {
      return inflate(fromBase64Url(compressed[1]), { to: 'string' });
    } catch {
      return null;
    }
  }
  const plain = /[#&](?:d|text)=([^&]+)/.exec(hash);
  if (plain) {
    try {
      return decodeURIComponent(plain[1].replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return null;
}
