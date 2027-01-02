const encoder = new TextEncoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function readSecret(name: string): Uint8Array {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Missing Edge Function secret: " + name);

  let decoded: Uint8Array;
  try {
    decoded = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  } catch {
    throw new Error(name + " must be base64-encoded");
  }
  if (decoded.length !== 32) throw new Error(name + " must decode to exactly 32 bytes");
  return decoded;
}

let encryptionKeyPromise: Promise<CryptoKey> | undefined;
let fingerprintKeyPromise: Promise<CryptoKey> | undefined;

function encryptionKey(): Promise<CryptoKey> {
  encryptionKeyPromise ??= crypto.subtle.importKey(
    "raw",
    toArrayBuffer(readSecret("GIFT_CARD_ENCRYPTION_KEY")),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  return encryptionKeyPromise;
}

function fingerprintKey(): Promise<CryptoKey> {
  fingerprintKeyPromise ??= crypto.subtle.importKey(
    "raw",
    toArrayBuffer(readSecret("GIFT_CARD_FINGERPRINT_KEY")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return fingerprintKeyPromise;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function encryptGiftCode(code: string): Promise<{
  code_ciphertext: string;
  code_iv: string;
  code_fingerprint: string;
}> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    await encryptionKey(),
    encoder.encode(code),
  );

  const canonical = code.normalize("NFKC").trim().toUpperCase();
  const fingerprint = await crypto.subtle.sign(
    "HMAC",
    await fingerprintKey(),
    encoder.encode(canonical),
  );

  return {
    code_ciphertext: toBase64(new Uint8Array(encrypted)),
    code_iv: toBase64(iv),
    code_fingerprint: toHex(new Uint8Array(fingerprint)),
  };
}

export async function decryptGiftCode(ciphertext: string, iv: string): Promise<string> {
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(fromBase64(iv)) },
    await encryptionKey(),
    toArrayBuffer(fromBase64(ciphertext)),
  );
  return new TextDecoder().decode(decrypted);
}
