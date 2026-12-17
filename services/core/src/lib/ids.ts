import crypto from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';

const PUBLIC_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function newUuidV7(): string {
  return uuidv7();
}

export function generatePublicReportId(length = 10): string {
  const bytes = crypto.randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    suffix += PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length];
  }
  return `rep_${suffix}`;
}
