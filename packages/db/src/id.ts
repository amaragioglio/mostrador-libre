// La interfaz corre en el WebView y las pruebas en Node: ambos traen `crypto`.
declare const crypto: { getRandomValues(array: Uint8Array): Uint8Array };

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

/**
 * UUID v7 (RFC 9562): 48 bits con la hora en milisegundos y 74 bits al azar.
 * Empieza por la hora, así que los IDs nuevos quedan ordenados en el índice, y
 * es único sin coordinarse con nadie (sincronización futura, ADR 0001).
 */
export function uuidv7(
  now: number = Date.now(),
  random: Uint8Array = crypto.getRandomValues(new Uint8Array(10)),
): string {
  if (!Number.isSafeInteger(now) || now < 0 || now >= 2 ** 48) {
    throw new RangeError(`Hora inválida para un UUID v7: ${now}`);
  }
  if (random.length < 10) {
    throw new RangeError("Un UUID v7 necesita 10 bytes al azar");
  }

  const bytes = new Uint8Array(16);
  let time = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes.set(random.subarray(0, 10), 6);
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f); // versión 7
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f); // variante RFC 9562

  const hex = Array.from(bytes, (byte) => HEX[byte]).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
