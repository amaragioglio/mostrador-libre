import { formatMoney, formatQuantityValue } from "../money/locale";
import type { QuantityUnit } from "../money/quantity";
import { lineTotal } from "../sale/cart";
import type { PaymentMethod } from "../sale/payment";
import type { Sale } from "../sale/sale";

/**
 * Ticket no fiscal en papel (58 u 80 mm) para vista previa e impresión por la
 * impresora del sistema, o guardado como PDF. `buildTicket` es una función pura:
 * recibe una venta cerrada y los datos del comercio y devuelve las líneas ya
 * formateadas. No imprime ni genera PDF; nada de ESC/POS (eso es fase 2).
 */

export type TicketWidth = 58 | 80;

/** Datos del comercio que van al encabezado del ticket. */
export interface TicketStore {
  readonly name: string;
  readonly address?: string | null;
  readonly phone?: string | null;
  readonly taxId?: string | null;
}

/**
 * Textos que ve el cliente o el comerciante. Los aporta la app desde su archivo
 * de traducción (`es.ts`), para que `core` no escriba textos sueltos de interfaz.
 */
export interface TicketLabels {
  readonly nonFiscal: string;
  readonly total: string;
  readonly change: string;
  readonly paymentMethods: Readonly<Record<PaymentMethod, string>>;
  readonly units: Readonly<Record<QuantityUnit, string>>;
}

export interface TicketOptions {
  readonly width: TicketWidth;
  readonly locale: string;
  /** Momento del ticket; por defecto, el actual. Solo para pruebas deterministas. */
  readonly now?: Date;
}

/** Una línea del ticket: texto alineado, fila con importe a la derecha o separador. */
export type TicketLine =
  | { readonly type: "text"; readonly text: string; readonly align: "left" | "center" | "right" }
  | { readonly type: "row"; readonly left: string; readonly right: string }
  | { readonly type: "divider" };

export interface Ticket {
  readonly width: TicketWidth;
  readonly lines: readonly TicketLine[];
}

/** Caracteres por línea de un ticket térmico típico (fuente monoespaciada). */
const COLUMNS: Readonly<Record<TicketWidth, number>> = { 58: 32, 80: 48 };

/** Espacio mínimo que se deja entre la etiqueta y el importe de una fila. */
const ROW_GAP = 2;

/** Parte un texto en líneas de a lo sumo `width` caracteres, sin cortar palabras. */
function wrap(text: string, width: number): string[] {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "");
  const lines: string[] = [];
  let current = "";

  // Una palabra más larga que el ancho se corta en trozos; no se pierde.
  const splitLongWord = (word: string): string => {
    let rest = word;
    while (rest.length > width) {
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    return rest;
  };

  for (const raw of words) {
    const word = splitLongWord(raw);
    if (word === "") continue;
    if (current === "") {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== "") lines.push(current);
  return lines.length > 0 ? lines : [""];
}

/** Fila con etiqueta a la izquierda e importe a la derecha, partiendo la etiqueta si no cabe. */
function rowLines(left: string, right: string, width: number): TicketLine[] {
  const leftWidth = Math.max(1, width - right.length - ROW_GAP);
  const pieces = wrap(left, leftWidth);
  return pieces.map((piece, index) => ({
    type: "row" as const,
    left: piece,
    right: index === pieces.length - 1 ? right : "",
  }));
}

function formatDateTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(date);
}

/** Arma las líneas del ticket para el ancho pedido. Pura: mismo input, mismas líneas. */
export function buildTicket(
  sale: Sale,
  store: TicketStore,
  labels: TicketLabels,
  options: TicketOptions,
): Ticket {
  const { width, locale } = options;
  const columns = COLUMNS[width];
  const now = options.now ?? new Date();
  const lines: TicketLine[] = [];

  const pushText = (text: string, align: "left" | "center" | "right") => {
    for (const piece of wrap(text, columns)) {
      lines.push(Object.freeze({ type: "text", text: piece, align }));
    }
  };
  const pushRow = (left: string, right: string) => {
    for (const line of rowLines(left, right, columns)) {
      lines.push(Object.freeze(line));
    }
  };
  const divider = () => lines.push(Object.freeze({ type: "divider" }));

  // Encabezado: comercio y la leyenda de comprobante no fiscal.
  pushText(store.name, "center");
  if (store.address) pushText(store.address, "center");
  if (store.phone) pushText(store.phone, "center");
  if (store.taxId) pushText(store.taxId, "center");
  divider();
  pushText(labels.nonFiscal, "center");
  divider();
  pushText(formatDateTime(now, locale), "center");
  divider();

  // Líneas de la venta: nombre y, debajo, cantidad × precio y el importe.
  for (const line of sale.lines) {
    const quantity = formatQuantityValue(line.quantity, locale);
    const unit = labels.units[line.quantity.unit];
    const unitPrice = formatMoney(line.unitPrice, locale);
    const total = formatMoney(lineTotal(line), locale);
    pushText(line.productName, "left");
    pushRow(`${quantity} ${unit} × ${unitPrice}`, total);
  }
  divider();

  // Total, cada medio de pago por separado y el vuelto (si lo hay).
  pushRow(labels.total, formatMoney(sale.total, locale));
  for (const payment of sale.payments) {
    pushRow(
      payment.paymentMethod?.name ?? labels.paymentMethods[payment.method],
      formatMoney(payment.amount, locale),
    );
  }
  if (sale.change) {
    pushRow(labels.change, formatMoney(sale.change.amount, locale));
  }

  divider();
  pushText(labels.nonFiscal, "center");

  return Object.freeze({ width, lines: Object.freeze(lines) });
}
