import { describe, expect, it } from "vitest";
import { formatMoney } from "../money/locale";
import { money } from "../money/money";
import { quantity, wholeQuantity } from "../money/quantity";
import { addLine, emptyCart } from "../sale/cart";
import { catalogPayment, payment, paymentSchema } from "../sale/payment";
import { addPaymentMethod, deactivatePaymentMethod } from "../sale/payment-method-catalog";
import { closeSale, type Sale } from "../sale/sale";
import { buildTicket, type Ticket, type TicketLabels, type TicketStore } from "./ticket";

const store: TicketStore = {
  name: "Bodegón La Esquina",
  address: "Av. Siempre Viva 123",
  phone: "555 123 456",
  taxId: "RUC J-12345678-9",
};

const labels: TicketLabels = {
  nonFiscal: "Comprobante no fiscal",
  total: "Total",
  change: "Vuelto",
  paymentMethods: {
    cash: "Efectivo",
    mobile_payment: "Pago móvil",
    transfer: "Transferencia",
    card: "Tarjeta",
    zelle: "Zelle",
    other: "Otro",
  },
  units: { unit: "u", kg: "kg", l: "l" },
};

const locale = "es-AR";
const now = new Date("2026-12-03T10:30:00");

const flour = {
  id: "p-flour",
  name: "Harina 1 kg",
  saleUnit: "unit",
  price: money(500, "USD"),
} as const;
const cheese = {
  id: "p-cheese",
  name: "Queso blanco",
  saleUnit: "kg",
  price: money(800, "USD"),
} as const;

/** Total 10,00 USD y vuelto 10,00 USD: paga 20 USD en efectivo. */
function saleWithChange(): Sale {
  let cart = emptyCart("USD");
  cart = addLine(cart, { id: "l1", product: flour, quantity: wholeQuantity(1, "unit") });
  cart = addLine(cart, { id: "l2", product: cheese, quantity: quantity(625, "kg") });
  return closeSale(cart, [payment({ method: "cash", amount: money(2000, "USD") })]);
}

function ticket(sale: Sale, width: 58 | 80): Ticket {
  return buildTicket(sale, store, labels, { width, locale, now });
}

function textLines(t: Ticket): readonly string[] {
  return t.lines
    .filter((line) => line.type === "text")
    .map((line) => (line.type === "text" ? line.text : ""));
}

describe("buildTicket", () => {
  it("muestra el nombre del medio propio en un pago histórico tras desactivarlo", () => {
    const id = "019b1b9e-2000-7000-8000-000000000099";
    const catalog = addPaymentMethod([], {
      id,
      name: "Biopago",
      type: "other",
      currency: "USD",
      allowsChange: false,
      requiresReference: true,
    });
    const p = catalogPayment(catalog, {
      paymentMethodId: id,
      amount: money(2000, "USD"),
      reference: "123456",
    });
    expect(deactivatePaymentMethod(catalog, id)[0]?.active).toBe(false);
    const oldPayment = paymentSchema.parse(JSON.parse(JSON.stringify(p)));
    const sale = { ...saleWithChange(), payments: [oldPayment], change: null };
    expect(ticket(sale, 80).lines).toContainEqual(
      expect.objectContaining({ type: "row", left: "Biopago" }),
    );
  });
  it("devuelve un ticket inmutable con el ancho pedido", () => {
    const t = ticket(saleWithChange(), 80);
    expect(t.width).toBe(80);
    expect(Object.isFrozen(t)).toBe(true);
    expect(Object.isFrozen(t.lines)).toBe(true);
  });

  it("incluye el encabezado del comercio", () => {
    const t = ticket(saleWithChange(), 80);
    const texts = textLines(t);
    expect(texts).toContain("Bodegón La Esquina");
    expect(texts).toContain("Av. Siempre Viva 123");
    expect(texts).toContain("555 123 456");
    expect(texts).toContain("RUC J-12345678-9");
  });

  it("repite la leyenda de comprobante no fiscal (arriba y abajo)", () => {
    const t = ticket(saleWithChange(), 58);
    const legends = textLines(t).filter((text) => text === "Comprobante no fiscal");
    expect(legends.length).toBeGreaterThanOrEqual(2);
  });

  it("formatea los montos con las funciones de money de core", () => {
    const sale = saleWithChange();
    const t = ticket(sale, 80);
    const rows = t.lines.filter((line) => line.type === "row");

    const totalRow = rows.find((line) => line.type === "row" && line.left === "Total");
    expect(totalRow && totalRow.type === "row" && totalRow.right).toBe(
      formatMoney(sale.total, locale),
    );

    const changeRow = rows.find((line) => line.type === "row" && line.left === "Vuelto");
    expect(changeRow && changeRow.type === "row" && changeRow.right).toBe(
      formatMoney(sale.change?.amount ?? money(0, "USD"), locale),
    );

    const cashRow = rows.find((line) => line.type === "row" && line.left === "Efectivo");
    expect(cashRow && cashRow.type === "row" && cashRow.right).toBe(
      formatMoney(money(2000, "USD"), locale),
    );
  });

  it("lista cada línea de la venta con cantidad, precio y su importe", () => {
    const t = ticket(saleWithChange(), 80);
    const texts = textLines(t);
    expect(texts).toContain("Harina 1 kg");
    expect(texts).toContain("Queso blanco");

    const rows = t.lines.filter((line) => line.type === "row");
    expect(rows.some((line) => line.type === "row" && line.left === "1 u × US$ 5,00")).toBe(true);
    expect(rows.some((line) => line.type === "row" && line.left === "0,625 kg × US$ 8,00")).toBe(
      true,
    );
  });

  it("sin vuelto no imprime la fila de vuelto", () => {
    let cart = emptyCart("USD");
    cart = addLine(cart, { id: "l1", product: flour, quantity: wholeQuantity(1, "unit") });
    const sale = closeSale(cart, [payment({ method: "cash", amount: money(500, "USD") })]);
    const t = ticket(sale, 80);
    const rows = t.lines.filter((line) => line.type === "row");
    expect(rows.some((line) => line.type === "row" && line.left === "Vuelto")).toBe(false);
  });

  it("muestra cada medio de pago en la moneda en que se pagó", () => {
    const usdVes = { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" } as const;
    let cart = emptyCart("USD");
    cart = addLine(cart, { id: "l1", product: flour, quantity: wholeQuantity(2, "unit") });
    const sale = closeSale(cart, [
      payment({ method: "mobile_payment", amount: money(36500, "VES"), exchangeRate: usdVes }),
    ]);
    const t = ticket(sale, 80);
    const rows = t.lines.filter((line) => line.type === "row");
    expect(
      rows.some(
        (line) =>
          line.type === "row" &&
          line.left === "Pago móvil" &&
          line.right === formatMoney(money(36500, "VES"), locale),
      ),
    ).toBe(true);
  });

  it("parte un nombre largo en 58 mm y lo deja en una línea en 80 mm", () => {
    const longName = "Producto con un nombre bastante largo aqui";
    let cart = emptyCart("USD");
    cart = addLine(cart, {
      id: "l1",
      product: { id: "p-long", name: longName, saleUnit: "unit", price: money(100, "USD") },
      quantity: wholeQuantity(1, "unit"),
    });
    const sale = closeSale(cart, [payment({ method: "cash", amount: money(100, "USD") })]);

    const narrow = ticket(sale, 58);
    const wide = ticket(sale, 80);
    const nameLines = (t: Ticket) =>
      t.lines
        .filter((line) => line.type === "text" && line.align === "left")
        .map((line) => (line.type === "text" ? line.text : ""));

    expect(nameLines(narrow).length).toBeGreaterThan(nameLines(wide).length);
    expect(nameLines(wide)).toEqual([longName]);
    expect(nameLines(narrow).every((line) => line.length <= 32)).toBe(true);
  });

  it("usa la fecha y hora pasadas por opciones", () => {
    const t = ticket(saleWithChange(), 80);
    const expected = new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
    }).format(now);
    expect(textLines(t)).toContain(expected);
  });
});
