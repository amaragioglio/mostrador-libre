import { type CurrencyCode, minorUnits } from "../money/currency";
import type { Money } from "../money/money";
import type { QuantityUnit } from "../money/quantity";
import { currencyCodeSchema, moneyInputSchema, quantityUnitSchema } from "../money/schemas";
import { type ProductInput, productInputSchema } from "./product";

/**
 * Importación del catálogo desde CSV (Excel lo abre y lo guarda igual).
 * Lógica pura: parsea, valida con los esquemas de `core` y devuelve cada fila
 * como un producto válido o con sus errores, para que la app muestre la vista
 * previa. La escritura en la base vive en `packages/db`.
 */

export type ImportColumn = "name" | "barcode" | "saleUnit" | "price" | "currency";

/** Columnas de la plantilla, en orden, con el encabezado que ve el comercio. */
export const IMPORT_COLUMN_HEADERS: readonly (readonly [ImportColumn, string])[] = [
  ["name", "nombre"],
  ["barcode", "codigo_de_barras"],
  ["saleUnit", "unidad_de_venta"],
  ["price", "precio"],
  ["currency", "moneda"],
];

const HEADER_BY_TEXT = new Map(IMPORT_COLUMN_HEADERS.map(([key, header]) => [header, key]));

export type ImportErrorCode =
  | "missing_name"
  | "invalid_currency"
  | "invalid_unit"
  | "invalid_price"
  | "duplicate_in_file";

export interface ImportFieldError {
  column: ImportColumn;
  code: ImportErrorCode;
  /** Dato extra para el mensaje (p. ej. la fila del duplicado). */
  detail?: string;
}

export interface ImportRow {
  /** Fila física del archivo (la cabecera es la fila 1). */
  row: number;
  data?: ProductInput;
  errors?: ImportFieldError[];
}

export type CatalogImportResult = { ok: true; rows: ImportRow[] } | { ok: false; error: string };

/**
 * Separa un CSV en filas y columnas, respetando comillas y `""` escapado.
 * `delimiter` es `,` o `;` (los Excel en español usan `;` porque la coma es
 * el separador decimal).
 */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  while (i < text.length) {
    const char = text[i] ?? "";
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      } else {
        field += char;
      }
      i++;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else {
      field += char;
    }
    i++;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function validateRow(
  values: Partial<Record<ImportColumn, string>>,
  locale: string,
): { data: ProductInput; errors?: never } | { data?: never; errors: ImportFieldError[] } {
  const errors: ImportFieldError[] = [];
  const name = (values.name ?? "").trim();
  const barcode = (values.barcode ?? "").trim() || null;

  if (name === "") errors.push({ column: "name", code: "missing_name" });

  const currency = currencyCodeSchema.safeParse((values.currency ?? "").trim());
  if (!currency.success) errors.push({ column: "currency", code: "invalid_currency" });

  const saleUnit = quantityUnitSchema.safeParse((values.saleUnit ?? "").trim());
  if (!saleUnit.success) errors.push({ column: "saleUnit", code: "invalid_unit" });

  let price: Money | undefined;
  if (currency.success) {
    const parsed = moneyInputSchema(currency.data, locale).safeParse(values.price ?? "");
    if (parsed.success) price = parsed.data;
    else errors.push({ column: "price", code: "invalid_price" });
  }

  let saleUnitValue: QuantityUnit | undefined;
  if (saleUnit.success) saleUnitValue = saleUnit.data;

  if (errors.length > 0 || !price || !saleUnitValue) return { errors };

  const product = productInputSchema.safeParse({ name, barcode, saleUnit: saleUnitValue, price });
  if (!product.success) {
    for (const issue of product.error.issues) {
      const field = issue.path[0];
      if (field === "name") errors.push({ column: "name", code: "missing_name" });
      else if (field === "price") errors.push({ column: "price", code: "invalid_price" });
    }
    return { errors };
  }
  return { data: product.data };
}

/**
 * Lee un CSV de catálogo y devuelve una fila por producto: válida (`data`) o
 * con sus errores (`errors`). Detecta cabeceras faltantes y códigos de barras
 * repetidos dentro del propio archivo.
 */
export function parseCatalogImport(csv: string, locale: string): CatalogImportResult {
  const text = csv.replace(/^\uFEFF/, "");
  if (text.trim() === "") return { ok: false, error: "El archivo está vacío" };

  const firstLine = text.split(/\r\n|\r|\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes(";") ? ";" : ",";
  const parsed = parseCsv(text, delimiter);

  const headerRow = parsed[0] ?? [];
  const columnIndex = new Map<ImportColumn, number>();
  headerRow.forEach((cell, index) => {
    const column = HEADER_BY_TEXT.get(cell.trim());
    if (column && !columnIndex.has(column)) columnIndex.set(column, index);
  });

  const missing = IMPORT_COLUMN_HEADERS.filter(([column]) => !columnIndex.has(column)).map(
    ([, header]) => header,
  );
  if (missing.length > 0) {
    return { ok: false, error: `Faltan columnas: ${missing.join(", ")}` };
  }

  const rows: ImportRow[] = [];
  const seenBarcodes = new Map<string, number>();

  for (let i = 1; i < parsed.length; i++) {
    const cells = parsed[i] ?? [];
    if (cells.every((cell) => cell.trim() === "")) continue;
    const row = i + 1;
    const values: Partial<Record<ImportColumn, string>> = {};
    for (const [column, index] of columnIndex) values[column] = cells[index] ?? "";

    const result = validateRow(values, locale);
    if (result.errors) {
      rows.push({ row, errors: result.errors });
      continue;
    }
    const barcode = result.data.barcode;
    if (barcode) {
      const first = seenBarcodes.get(barcode);
      if (first !== undefined) {
        rows.push({
          row,
          errors: [{ column: "barcode", code: "duplicate_in_file", detail: String(first) }],
        });
        continue;
      }
      seenBarcodes.set(barcode, row);
    }
    rows.push({ row, data: result.data });
  }

  return { ok: true, rows };
}

/** Plantilla descargable: cabecera + dos filas de ejemplo (delimitador `;`). */
export function catalogTemplateCsv(currency: CurrencyCode): string {
  const header = IMPORT_COLUMN_HEADERS.map(([, text]) => text).join(";");
  const examples = [
    [
      "Arroz 1 kg",
      "7790070012345",
      "unit",
      minorUnits(currency) === 0 ? "12" : "12,50",
      currency,
    ].join(";"),
    ["Tomate perita", "", "kg", "399", currency].join(";"),
  ];
  return `${[header, ...examples].join("\r\n")}\r\n`;
}
