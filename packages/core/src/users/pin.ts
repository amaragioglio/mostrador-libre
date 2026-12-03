import { z } from "zod";
import { pinSchema } from "./user";

// Web Crypto existe en los WebViews de Tauri y en Node. Interfaz mínima para
// conservar core sin tipos DOM, imports nativos ni dependencias de la app.
declare const crypto: {
  getRandomValues(array: Uint8Array): Uint8Array;
  subtle: {
    importKey(
      format: "raw",
      data: Uint8Array,
      algorithm: "PBKDF2",
      extractable: false,
      usages: string[],
    ): Promise<unknown>;
    deriveBits(
      algorithm: { name: "PBKDF2"; salt: Uint8Array; iterations: number; hash: "SHA-256" },
      key: unknown,
      length: number,
    ): Promise<ArrayBuffer>;
  };
};

export const PIN_HASH_ITERATIONS = 600_000;
const PREFIX = "pbkdf2-sha256$600000$";
export const pinHashSchema = z
  .string()
  .regex(/^pbkdf2-sha256\$600000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function derive(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  const bytes = Uint8Array.from(pin, (digit) => digit.charCodeAt(0));
  try {
    const key = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt,
          iterations: PIN_HASH_ITERATIONS,
          hash: "SHA-256",
        },
        key,
        256,
      ),
    );
  } finally {
    bytes.fill(0);
  }
}

/** Sal aleatoria de 128 bits y PBKDF2-HMAC-SHA256; no guarda el PIN. */
export async function hashPin(input: string): Promise<string> {
  const pin = pinSchema.parse(input);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${PREFIX}${hex(salt)}$${hex(await derive(pin, salt))}`;
}

export async function verifyPin(input: string, encoded: string): Promise<boolean> {
  const valid = pinSchema.safeParse(input);
  if (!valid.success) return false;
  const stored = pinHashSchema.parse(encoded);
  const [saltHex = "", expected = ""] = stored.slice(PREFIX.length).split("$");
  const salt = Uint8Array.from(saltHex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));
  const actual = hex(await derive(valid.data, salt));
  // Recorre el resultado entero, sin terminar en el primer byte distinto.
  let difference = 0;
  for (let i = 0; i < actual.length; i++)
    difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
