import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import { quantity, wholeQuantity } from "../money/quantity";
import {
  addLine,
  cartSchema,
  cartTotal,
  changeLineQuantity,
  emptyCart,
  lineTotal,
  removeLine,
} from "./cart";

const tomato = {
  id: "p-tomato",
  name: "Tomate perita",
  saleUnit: "kg",
  price: money(399, "USD"),
} as const;
const soda = {
  id: "p-soda",
  name: "Gaseosa 2 L",
  saleUnit: "unit",
  price: money(250, "USD"),
} as const;

function sampleCart() {
  let cart = emptyCart("USD");
  cart = addLine(cart, { id: "l1", product: tomato, quantity: quantity(750, "kg") });
  cart = addLine(cart, { id: "l2", product: soda, quantity: wholeQuantity(2, "unit") });
  return cart;
}

describe("carrito", () => {
  it("arranca vacío con total cero", () => {
    const cart = emptyCart("VES");
    expect(cart.lines).toEqual([]);
    expect(cartTotal(cart)).toEqual(money(0, "VES"));
  });

  it("agrega líneas y suma el total redondeando por línea (venta por kg)", () => {
    const cart = sampleCart();
    expect(cart.lines).toHaveLength(2);
    // 3,99 × 0,750 = 2,9925 → 2,99; 2,50 × 2 = 5,00
    expect(cartTotal(cart)).toEqual(money(799, "USD"));
  });

  it("redondea cada línea antes de sumar (no al final)", () => {
    // 0,01 × 0,500 = 0,005 → 0,01 por línea; dos líneas → 0,02 (sumar primero daría 0,01)
    const candy = {
      id: "p-candy",
      name: "Caramelo",
      saleUnit: "kg",
      price: money(1, "USD"),
    } as const;
    let cart = emptyCart("USD");
    cart = addLine(cart, { id: "a", product: candy, quantity: quantity(500, "kg") });
    cart = addLine(cart, { id: "b", product: candy, quantity: quantity(500, "kg") });
    expect(cartTotal(cart)).toEqual(money(2, "USD"));
  });

  it("congela el precio al agregar: cambiar el catálogo no cambia la línea", () => {
    const cart = addLine(emptyCart("USD"), {
      id: "l1",
      product: soda,
      quantity: wholeQuantity(1, "unit"),
    });
    const repriced = { ...soda, price: money(300, "USD") };
    const after = changeLineQuantity(cart, "l1", wholeQuantity(3, "unit"));
    expect(after.lines[0]?.unitPrice).toEqual(money(250, "USD"));
    expect(cartTotal(after)).toEqual(money(750, "USD"));
    // El mismo producto con precio nuevo entra como otra línea, con su precio.
    const both = addLine(after, {
      id: "l2",
      product: repriced,
      quantity: wholeQuantity(1, "unit"),
    });
    expect(both.lines.map((line) => line.unitPrice.minor)).toEqual([250, 300]);
  });

  it("respeta un total fijo (etiqueta de balanza con importe)", () => {
    // La etiqueta fija el total: el precio sigue siendo el del catálogo, pero
    // el importe de la línea es exactamente el de la etiqueta.
    const cart = addLine(emptyCart("USD"), {
      id: "l1",
      product: soda,
      quantity: wholeQuantity(1, "unit"),
      fixedTotal: money(1250, "USD"),
    });
    expect(cart.lines[0]?.unitPrice).toEqual(money(250, "USD"));
    expect(cart.lines[0] && lineTotal(cart.lines[0])).toEqual(money(1250, "USD"));
    expect(cartTotal(cart)).toEqual(money(1250, "USD"));
  });

  it("no cambia la cantidad de una línea con total fijo (FIXED_TOTAL_LINE)", () => {
    // Si se pudiera, 3 unidades (o 1 kg en vez de 0,340) seguirían cobrando el
    // importe de una sola etiqueta.
    const cart = addLine(emptyCart("USD"), {
      id: "l1",
      product: soda,
      quantity: wholeQuantity(1, "unit"),
      fixedTotal: money(1251, "USD"),
    });
    expect(() => changeLineQuantity(cart, "l1", wholeQuantity(3, "unit"))).toThrow(
      expect.objectContaining({ name: "SaleError", code: "FIXED_TOTAL_LINE" }),
    );
    // El carrito queda como estaba.
    expect(cart.lines[0]?.quantity).toEqual(wholeQuantity(1, "unit"));
    expect(cartTotal(cart)).toEqual(money(1251, "USD"));
  });

  it("rechaza un total fijo en otra moneda o negativo", () => {
    expect(() =>
      addLine(emptyCart("USD"), {
        id: "x",
        product: soda,
        quantity: wholeQuantity(1, "unit"),
        fixedTotal: money(1250, "VES"),
      }),
    ).toThrow(expect.objectContaining({ code: "CURRENCY_MISMATCH" }));
    expect(() =>
      addLine(emptyCart("USD"), {
        id: "x",
        product: soda,
        quantity: wholeQuantity(1, "unit"),
        fixedTotal: money(-1, "USD"),
      }),
    ).toThrow(expect.objectContaining({ code: "INVALID_PRICE" }));
  });

  it("es inmutable: cada cambio devuelve un carrito nuevo", () => {
    const cart = sampleCart();
    const removed = removeLine(cart, "l1");
    expect(cart.lines).toHaveLength(2);
    expect(removed.lines.map((line) => line.id)).toEqual(["l2"]);
    expect(Object.isFrozen(cart)).toBe(true);
    expect(Object.isFrozen(cart.lines)).toBe(true);
    expect(Object.isFrozen(cart.lines[0])).toBe(true);
  });

  it("cambia la cantidad de una línea por kg", () => {
    const cart = changeLineQuantity(sampleCart(), "l1", quantity(1250, "kg"));
    // 3,99 × 1,250 = 4,9875 → 4,99; + 5,00
    expect(cartTotal(cart)).toEqual(money(999, "USD"));
  });

  it("rechaza cantidad cero o negativa", () => {
    expect(() =>
      addLine(emptyCart("USD"), { id: "x", product: soda, quantity: wholeQuantity(0, "unit") }),
    ).toThrow(expect.objectContaining({ code: "INVALID_QUANTITY" }));
    expect(() => changeLineQuantity(sampleCart(), "l1", quantity(-1, "kg"))).toThrow(
      expect.objectContaining({ code: "INVALID_QUANTITY" }),
    );
  });

  it("rechaza una unidad distinta a la de venta del producto", () => {
    expect(() =>
      addLine(emptyCart("USD"), { id: "x", product: tomato, quantity: wholeQuantity(1, "unit") }),
    ).toThrow(expect.objectContaining({ code: "UNIT_MISMATCH" }));
    expect(() => changeLineQuantity(sampleCart(), "l1", wholeQuantity(1, "unit"))).toThrow(
      expect.objectContaining({ code: "UNIT_MISMATCH" }),
    );
  });

  it("rechaza un precio en otra moneda que la venta", () => {
    expect(() =>
      addLine(emptyCart("VES"), { id: "x", product: soda, quantity: wholeQuantity(1, "unit") }),
    ).toThrow(expect.objectContaining({ code: "CURRENCY_MISMATCH" }));
  });

  it("rechaza ids repetidos, vacíos o inexistentes", () => {
    expect(() =>
      addLine(sampleCart(), { id: "l1", product: soda, quantity: wholeQuantity(1, "unit") }),
    ).toThrow(expect.objectContaining({ code: "DUPLICATE_LINE" }));
    expect(() =>
      addLine(emptyCart("USD"), { id: " ", product: soda, quantity: wholeQuantity(1, "unit") }),
    ).toThrow(expect.objectContaining({ code: "INVALID_LINE_ID" }));
    expect(() => removeLine(sampleCart(), "nope")).toThrow(
      expect.objectContaining({ code: "LINE_NOT_FOUND" }),
    );
  });
});

describe("carrito: precio congelado de verdad (revisión de Codex en #43)", () => {
  it("cambiar los objetos del llamador después no cambia la línea", () => {
    const price = { minor: 1000, currency: "VES" as const };
    const product = { id: "p", name: "Pan", saleUnit: "unit", price } as const;
    const qty = { ...wholeQuantity(1, "unit") };
    let cart = addLine(emptyCart("VES"), { id: "l1", product, quantity: qty });
    price.minor = 2000;
    (qty as { milli: number }).milli = 5000;
    expect(cartTotal(cart)).toEqual(money(1000, "VES"));

    const newQty = { ...wholeQuantity(2, "unit") };
    cart = changeLineQuantity(cart, "l1", newQty);
    (newQty as { milli: number }).milli = 9000;
    expect(cartTotal(cart)).toEqual(money(2000, "VES"));
    expect(Object.isFrozen(cart.lines[0]?.unitPrice)).toBe(true);
    expect(Object.isFrozen(cart.lines[0]?.quantity)).toBe(true);
  });
});

describe("cartSchema", () => {
  const stored = {
    currency: "USD",
    lines: [
      {
        id: "l1",
        productId: "p-tomato",
        productName: "Tomate perita",
        quantity: { milli: 750, unit: "kg" },
        unitPrice: { minor: 399, currency: "USD" },
      },
    ],
  };

  it("lee un carrito guardado y lo deja congelado", () => {
    const cart = cartSchema.parse(stored);
    expect(cartTotal(cart)).toEqual(money(299, "USD"));
    expect(Object.isFrozen(cart.lines[0])).toBe(true);
  });

  it("rechaza líneas en otra moneda, con cantidad cero o repetidas", () => {
    const [line] = stored.lines;
    expect(() =>
      cartSchema.parse({
        ...stored,
        lines: [{ ...line, unitPrice: { minor: 1, currency: "VES" } }],
      }),
    ).toThrow(/VES/);
    expect(() =>
      cartSchema.parse({ ...stored, lines: [{ ...line, quantity: { milli: 0, unit: "kg" } }] }),
    ).toThrow(/mayor que cero/);
    expect(() => cartSchema.parse({ ...stored, lines: [line, line] })).toThrow(/Ya hay/);
  });

  it("rechaza datos rotos (precio con decimales, moneda desconocida)", () => {
    const [line] = stored.lines;
    expect(() =>
      cartSchema.parse({
        ...stored,
        lines: [{ ...line, unitPrice: { minor: 3.99, currency: "USD" } }],
      }),
    ).toThrow();
    expect(() => cartSchema.parse({ ...stored, currency: "XYZ" })).toThrow();
  });
});
