/**
 * Decodifica el contenido de un CSV. Excel en español puede guardar el CSV en
 * Windows-1252 (ANSI); se intenta UTF-8 y, si falla, Windows-1252.
 */
export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}
