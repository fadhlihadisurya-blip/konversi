const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[a-f0-9]+$/i.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveKeyHex(
  password: string,
  salt: Uint8Array
): Promise<string> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    HASH_BYTES * 8
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export async function hashLockPassword(
  password: string
): Promise<{ hash: string; salt: string }> {
  const saltBytes = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(saltBytes);
  const hash = await deriveKeyHex(password, saltBytes);
  return {
    hash,
    salt: bytesToHex(saltBytes),
  };
}

export async function verifyLockPassword(
  password: string,
  expectedHash: string,
  saltHex: string
): Promise<boolean> {
  const saltBytes = hexToBytes(saltHex);
  if (!saltBytes || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    return false;
  }
  const derived = await deriveKeyHex(password, saltBytes);
  return timingSafeEqualHex(derived.toLowerCase(), expectedHash.toLowerCase());
}
