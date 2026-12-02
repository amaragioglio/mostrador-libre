/**
 * Cuántas columnas devuelve un `SELECT`, contando la lista que hay entre
 * `select` y `from` (sin entrar en paréntesis ni comillas). Devuelve
 * `undefined` si no es un SELECT o si usa `*`: ahí no se puede saber.
 *
 * Sirve para detectar columnas con el mismo nombre: el driver devuelve cada
 * fila como objeto, así que dos columnas `id` quedan en una sola clave y los
 * valores siguientes se correrían de lugar.
 */
export function selectedColumnCount(query: string): number | undefined {
  const start = /^\s*select\s+(distinct\s+)?/i.exec(query);
  if (!start) return undefined;

  let depth = 0;
  let quote: string | undefined;
  let item = "";
  const items: string[] = [];

  for (let i = start[0].length; i < query.length; i++) {
    const char = query.charAt(i);
    if (quote) {
      if (char === quote) quote = undefined;
    } else if (char === "'" || char === '"' || char === "`") {
      quote = char;
    } else if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
    } else if (depth === 0 && char === ",") {
      items.push(item);
      item = "";
      continue;
    } else if (depth === 0 && /\s/.test(char) && /^\s+from\s/i.test(query.slice(i))) {
      break;
    }
    item += char;
  }
  items.push(item);

  if (items.some((text) => /(^|\.)\*$/.test(text.trim()))) return undefined;
  return items.length;
}

export class DuplicateColumnError extends Error {
  override name = "DuplicateColumnError";
  constructor(expected: number, received: number, query: string) {
    super(
      `La consulta pide ${expected} columnas y llegaron ${received}: hay columnas con el mismo nombre. ` +
        `En un JOIN, ponles alias distintos. Consulta: ${query}`,
    );
  }
}
