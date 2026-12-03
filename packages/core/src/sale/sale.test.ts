import { describe, expect, it } from "vitest";
import { exchangeRate } from "../money/exchange-rate";
import { money } from "../money/money";
import { quantity, wholeQuantity } from "../money/quantity";
import { addLine, emptyCart } from "./cart";
import { type PaymentMethod, payment, paymentSchema, paymentValue } from "./payment";
import { closeSale } from "./sale";

// 1 USD = 36,5 Bs
const usdVes = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" });
const usdArs = exchangeRate({ from: "USD", to: "ARS", rate: "1450", effectiveAt: "2026-12-01" });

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

/** Total 10,00 USD: 1 harina (5,00) + 0,625 kg de queso (8,00 × 0,625 = 5,00). */
function usdCart() {
  let cart = emptyCart("USD");
  cart = addLine(cart, { id: "l1", product: flour, quantity: wholeQuantity(1, "unit") });
  cart = addLine(cart, { id: "l2", product: cheese, quantity: quantity(625, "kg") });
  return cart;
}

const cashUsd = (minor: number) => payment({ method: "cash", amount: money(minor, "USD") });
const cashVes = (minor: number) =>
  payment({ method: "cash", amount: money(minor, "VES"), exchangeRate: usdVes });

describe("closeSale", () => {
  it("cierra con pago justo y sin vuelto", () => {
    const sale = closeSale(usdCart(), [cashUsd(1000)]);
    expect(sale.total).toEqual(money(1000, "USD"));
    expect(sale.paid).toEqual(money(1000, "USD"));
    expect(sale.change).toBeNull();
    expect(Object.isFrozen(sale)).toBe(true);
    expect(Object.isFrozen(sale.payments)).toBe(true);
  });

  it("da vuelto en efectivo en la moneda de la venta", () => {
    const sale = closeSale(usdCart(), [cashUsd(2000)]);
    expect(sale.change).toEqual({ amount: money(1000, "USD"), exchangeRate: null });
  });

  it("acepta pagos múltiples en dos monedas con su tasa (VES/USD)", () => {
    // 4,00 USD por pago móvil en Bs (146,00 Bs) + 6,00 USD en efectivo
    const sale = closeSale(usdCart(), [
      payment({ method: "mobile_payment", amount: money(14600, "VES"), exchangeRate: usdVes }),
      cashUsd(600),
    ]);
    expect(sale.paid).toEqual(money(1000, "USD"));
    expect(sale.payments[0]?.exchangeRate).toEqual(usdVes);
    expect(sale.change).toBeNull();
  });

  it("da vuelto en Bs sin perder centavos por la doble conversión", () => {
    // Paga 400 Bs por 10 USD (= 365 Bs): vuelto 35,00 Bs, no 35,04
    const sale = closeSale(usdCart(), [cashVes(40000)], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    expect(sale.paid).toEqual(money(1096, "USD"));
    expect(sale.change).toEqual({ amount: money(3500, "VES"), exchangeRate: usdVes });
  });

  it("da vuelto en Bs cuando pagó en dólares", () => {
    // Paga 20 USD por 10 USD: vuelto 10 USD = 365,00 Bs
    const sale = closeSale(usdCart(), [cashUsd(2000)], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    expect(sale.change).toEqual({ amount: money(36500, "VES"), exchangeRate: usdVes });
  });

  it("vuelto en Bs con pago mixto en dólares y Bs", () => {
    // 5 USD + 200 Bs; total 365 Bs → 182,50 + 200 − 365 = 17,50 Bs
    const sale = closeSale(usdCart(), [cashUsd(500), cashVes(20000)], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    expect(sale.change?.amount).toEqual(money(1750, "VES"));
  });

  it("venta en Bs pagada en dólares, vuelto en Bs", () => {
    const corn = {
      id: "p-corn",
      name: "Harina de maíz",
      saleUnit: "unit",
      price: money(3650, "VES"),
    } as const;
    const cart = addLine(emptyCart("VES"), {
      id: "l1",
      product: corn,
      quantity: wholeQuantity(2, "unit"),
    });
    // 73,00 Bs; paga 5 USD = 182,50 Bs → vuelto 109,50 Bs
    const sale = closeSale(cart, [
      payment({ method: "cash", amount: money(500, "USD"), exchangeRate: usdVes }),
    ]);
    expect(sale.total).toEqual(money(7300, "VES"));
    expect(sale.paid).toEqual(money(18250, "VES"));
    expect(sale.change).toEqual({ amount: money(10950, "VES"), exchangeRate: null });
  });

  it("no cierra si lo pagado (convertido) no cubre el total", () => {
    expect(() => closeSale(usdCart(), [cashUsd(999)])).toThrow(
      expect.objectContaining({ code: "INSUFFICIENT_PAYMENT" }),
    );
    // 364 Bs = 9,97 USD < 10 USD
    expect(() => closeSale(usdCart(), [cashVes(36400)])).toThrow(
      expect.objectContaining({ code: "INSUFFICIENT_PAYMENT" }),
    );
    expect(() => closeSale(usdCart(), [])).toThrow(
      expect.objectContaining({ code: "INSUFFICIENT_PAYMENT" }),
    );
  });

  it("no cierra una venta vacía", () => {
    expect(() => closeSale(emptyCart("USD"), [cashUsd(100)])).toThrow(
      expect.objectContaining({ code: "EMPTY_CART" }),
    );
  });

  it("el vuelto solo sale del efectivo", () => {
    // Tarjeta por más del total: no hay efectivo para dar vuelto
    expect(() =>
      closeSale(usdCart(), [payment({ method: "card", amount: money(1500, "USD") })]),
    ).toThrow(expect.objectContaining({ code: "CHANGE_WITHOUT_CASH" }));
    // 9 USD por Zelle + 2 USD en efectivo: sobra 1 USD, cabe en el efectivo
    const sale = closeSale(usdCart(), [
      payment({ method: "zelle", amount: money(900, "USD") }),
      cashUsd(200),
    ]);
    expect(sale.change?.amount).toEqual(money(100, "USD"));
    // 9 USD por transferencia + 0,50 en efectivo + 1 USD en tarjeta: sobra 0,50, cabe justo
    expect(
      closeSale(usdCart(), [
        payment({ method: "transfer", amount: money(900, "USD") }),
        cashUsd(50),
        payment({ method: "card", amount: money(100, "USD") }),
      ]).change?.amount,
    ).toEqual(money(50, "USD"));
    // …pero si sobra más que el efectivo, no
    expect(() =>
      closeSale(usdCart(), [
        payment({ method: "transfer", amount: money(1060, "USD") }),
        cashUsd(50),
      ]),
    ).toThrow(expect.objectContaining({ code: "CHANGE_WITHOUT_CASH" }));
  });

  it("exige la tasa correcta para el vuelto en otra moneda", () => {
    expect(() => closeSale(usdCart(), [cashUsd(2000)], { changeCurrency: "VES" })).toThrow(
      expect.objectContaining({ code: "MISSING_RATE" }),
    );
    expect(() =>
      closeSale(usdCart(), [cashUsd(2000)], { changeCurrency: "VES", changeExchangeRate: usdArs }),
    ).toThrow(expect.objectContaining({ code: "CURRENCY_MISMATCH" }));
    expect(() => closeSale(usdCart(), [cashUsd(2000)], { changeExchangeRate: usdVes })).toThrow(
      expect.objectContaining({ code: "UNEXPECTED_RATE" }),
    );
  });

  it("sin vuelto no pide tasa aunque el cajero eligiera otra moneda", () => {
    expect(closeSale(usdCart(), [cashUsd(1000)], { changeCurrency: "VES" }).change).toBeNull();
  });

  it("el vuelto nunca es negativo aunque el redondeo juegue en contra", () => {
    // Venta de 0,01 USD pagada con 1 Bs (= 0,03 USD): sobra 0,02 USD.
    // En Bs: 1,00 − 0,37 = 0,63 Bs. Siempre ≥ 0.
    const gum = { id: "p-gum", name: "Chicle", saleUnit: "unit", price: money(1, "USD") } as const;
    const cart = addLine(emptyCart("USD"), {
      id: "l1",
      product: gum,
      quantity: wholeQuantity(1, "unit"),
    });
    const sale = closeSale(cart, [cashVes(100)], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    expect(sale.change?.amount.minor).toBeGreaterThan(0);
    expect(sale.change?.amount).toEqual(money(63, "VES"));
  });
});

describe("closeSale: tasas del vuelto (revisión de Codex en #43)", () => {
  const arepa = {
    id: "p-arepa",
    name: "Harina de maíz",
    saleUnit: "unit",
    price: money(36500, "VES"),
  } as const;
  const vesCart = () =>
    addLine(emptyCart("VES"), { id: "l1", product: arepa, quantity: wholeQuantity(1, "unit") });
  const mixed = () => [
    payment({ method: "mobile_payment", amount: money(18250, "VES") }),
    payment({ method: "cash", amount: money(1000, "USD"), exchangeRate: usdVes }),
  ];

  it("con la misma tasa devuelve lo justo: 365 Bs, paga 182,50 Bs + 10 USD → 5 USD", () => {
    const sale = closeSale(vesCart(), mixed(), {
      changeCurrency: "USD",
      changeExchangeRate: usdVes,
    });
    expect(sale.change).toEqual({ amount: money(500, "USD"), exchangeRate: usdVes });
  });

  it("rechaza un vuelto con otra tasa que la del pago en esa moneda", () => {
    const otherRate = exchangeRate({
      from: "USD",
      to: "VES",
      rate: "73",
      effectiveAt: "2026-12-01",
    });
    expect(() =>
      closeSale(vesCart(), mixed(), { changeCurrency: "USD", changeExchangeRate: otherRate }),
    ).toThrow(expect.objectContaining({ code: "RATE_MISMATCH" }));
  });

  it("rechaza pagos en la moneda del vuelto con tasas distintas entre sí", () => {
    const otherRate = exchangeRate({
      from: "USD",
      to: "VES",
      rate: "40",
      effectiveAt: "2026-12-01",
    });
    const payments = [
      payment({ method: "cash", amount: money(500, "USD"), exchangeRate: usdVes }),
      payment({ method: "cash", amount: money(500, "USD"), exchangeRate: otherRate }),
    ];
    expect(() =>
      closeSale(vesCart(), payments, { changeCurrency: "USD", changeExchangeRate: usdVes }),
    ).toThrow(expect.objectContaining({ code: "RATE_MISMATCH" }));
  });

  it("el pago guarda copias: cambiar los objetos originales no cambia la venta", () => {
    const amount = { minor: 1000, currency: "USD" as const };
    const rate = { ...usdVes };
    const p = payment({ method: "cash", amount, exchangeRate: rate });
    amount.minor = 99;
    (rate as { rate: string }).rate = "1";
    expect(p.amount).toEqual(money(1000, "USD"));
    expect(p.exchangeRate).toEqual(usdVes);
    expect(Object.isFrozen(p.amount)).toBe(true);
  });
});

describe("payment", () => {
  it("rechaza montos cero o negativos y medios desconocidos", () => {
    expect(() => cashUsd(0)).toThrow(expect.objectContaining({ code: "INVALID_PAYMENT" }));
    expect(() => cashUsd(-100)).toThrow(expect.objectContaining({ code: "INVALID_PAYMENT" }));
    expect(() =>
      payment({ method: "bitcoin" as PaymentMethod, amount: money(100, "USD") }),
    ).toThrow(expect.objectContaining({ code: "INVALID_PAYMENT" }));
  });

  it("rechaza una tasa que no involucra la moneda del pago", () => {
    expect(() =>
      payment({ method: "cash", amount: money(100, "MXN"), exchangeRate: usdVes }),
    ).toThrow(expect.objectContaining({ code: "CURRENCY_MISMATCH" }));
  });

  it("pide la tasa si la moneda no es la de la venta y la rechaza si sobra", () => {
    expect(() =>
      paymentValue(payment({ method: "cash", amount: money(100, "VES") }), "USD"),
    ).toThrow(expect.objectContaining({ code: "MISSING_RATE" }));
    expect(() =>
      paymentValue(
        payment({ method: "cash", amount: money(100, "USD"), exchangeRate: usdVes }),
        "USD",
      ),
    ).toThrow(expect.objectContaining({ code: "UNEXPECTED_RATE" }));
    expect(() =>
      paymentValue(
        payment({ method: "cash", amount: money(100, "USD"), exchangeRate: usdVes }),
        "ARS",
      ),
    ).toThrow(expect.objectContaining({ code: "CURRENCY_MISMATCH" }));
  });
});

describe("paymentSchema", () => {
  it("lee un pago con tasa", () => {
    const parsed = paymentSchema.parse({
      method: "mobile_payment",
      amount: { minor: 36500, currency: "VES" },
      exchangeRate: { from: "USD", to: "VES", rate: "36.50", effectiveAt: "2026-12-01" },
    });
    expect(parsed.exchangeRate).toEqual(usdVes);
    expect(paymentValue(parsed, "USD")).toEqual(money(1000, "USD"));
    expect(Object.isFrozen(parsed)).toBe(true);
  });

  it("sin tasa queda en null", () => {
    expect(
      paymentSchema.parse({ method: "card", amount: { minor: 100, currency: "USD" } }).exchangeRate,
    ).toBeNull();
  });

  it("rechaza medios desconocidos, montos inválidos y tasas mal formadas", () => {
    const base = { method: "cash", amount: { minor: 100, currency: "USD" } };
    expect(() => paymentSchema.parse({ ...base, method: "cheque" })).toThrow();
    expect(() => paymentSchema.parse({ ...base, amount: { minor: 0, currency: "USD" } })).toThrow(
      /mayor que cero/,
    );
    expect(() =>
      paymentSchema.parse({ ...base, amount: { minor: 1.5, currency: "USD" } }),
    ).toThrow();
    expect(() =>
      paymentSchema.parse({
        ...base,
        exchangeRate: { from: "USD", to: "VES", rate: "36,5", effectiveAt: "2026-12-01" },
      }),
    ).toThrow();
  });
});
