import { describe, expect, it } from "vitest";
import {
  addLine,
  addPaymentMethod,
  type CatalogPaymentMethod,
  catalogPayment,
  closeSale,
  deactivatePaymentMethod,
  defaultPaymentMethods,
  emptyCart,
  exchangeRate,
  money,
  type PaymentMethodCatalog,
  paymentMethodCatalogSchema,
  wholeQuantity,
} from "../index";
// También se conserva la entrada que ya usaban los consumidores de core.
import { PAYMENT_METHODS, payment, paymentSchema } from "./payment";

function methodNamed(catalog: PaymentMethodCatalog, name: string): CatalogPaymentMethod {
  const method = catalog.find((item) => item.name === name);
  if (!method) throw new Error(`Falta el medio de prueba: ${name}`);
  return method;
}

const custom = {
  id: "019b1b9e-2000-7000-8000-000000000099",
  name: "Mercado Pago QR",
  type: "wallet",
  currency: "ARS",
  allowsChange: false,
  requiresReference: true,
} as const;

function cart(currency: "ARS" | "USD") {
  return addLine(emptyCart(currency), {
    id: "line-1",
    product: { id: "product-1", name: "Harina", price: money(1000, currency), saleUnit: "unit" },
    quantity: wholeQuantity(1, "unit"),
  });
}

describe("pagos con el catálogo del comercio", () => {
  it("conserva todos los medios históricos y el formato de pagos sin catálogo", () => {
    expect(PAYMENT_METHODS).toEqual([
      "cash",
      "mobile_payment",
      "transfer",
      "card",
      "zelle",
      "other",
    ]);
    for (const method of PAYMENT_METHODS) {
      const oldPayment = { method, amount: money(1000, "USD"), exchangeRate: null };
      expect(payment(oldPayment)).toEqual(oldPayment);
      expect(paymentSchema.parse(oldPayment)).toEqual(oldPayment);
      expect(closeSale(cart("USD"), [paymentSchema.parse(oldPayment)]).change).toBeNull();
    }
  });

  it("guarda la identidad de un medio propio junto con la referencia normalizada", () => {
    const catalog = addPaymentMethod(defaultPaymentMethods("AR"), custom);
    const p = catalogPayment(catalog, {
      paymentMethodId: custom.id,
      amount: money(1000, "ARS"),
      reference: "  QR-123  ",
    });
    expect(p.method).toBe("other");
    expect(p.reference).toBe("QR-123");
    expect(p.paymentMethod).toEqual({ ...custom, legacyMethod: "other" });
    expect(p.paymentMethod).not.toHaveProperty("active");
    expect(Object.isFrozen(p.paymentMethod)).toBe(true);
    expect(Object.isFrozen(p)).toBe(true);
  });

  it("lee el pago de una venta anterior tras desactivar el medio, sin consultar el catálogo", () => {
    const catalog = addPaymentMethod(defaultPaymentMethods("AR"), custom);
    const p = catalogPayment(catalog, {
      paymentMethodId: custom.id,
      amount: money(1000, "ARS"),
      reference: "QR-123",
    });
    const sale = closeSale(cart("ARS"), [p]);
    const stored: unknown = JSON.parse(JSON.stringify(sale.payments[0]));
    const disabled = deactivatePaymentMethod(catalog, custom.id);
    expect(() =>
      catalogPayment(disabled, {
        paymentMethodId: custom.id,
        amount: money(1000, "ARS"),
        reference: "QR-456",
      }),
    ).toThrow(/desactivado/);
    expect(paymentSchema.parse(stored)).toEqual(p);
    expect(paymentSchema.parse(stored).paymentMethod?.name).toBe("Mercado Pago QR");
    expect(sale.payments[0]).toEqual(p);
  });

  it.each([undefined, "", "   ", "a".repeat(121)])(
    "exige referencia válida cuando el medio la necesita: %j",
    (reference) => {
      const catalog = addPaymentMethod([], custom);
      expect(() =>
        catalogPayment(catalog, {
          paymentMethodId: custom.id,
          amount: money(100, "ARS"),
          reference,
        }),
      ).toThrow();
    },
  );

  it("rechaza un medio inexistente, una moneda distinta y montos inválidos", () => {
    const catalog = addPaymentMethod([], custom);
    expect(() =>
      catalogPayment([], { paymentMethodId: custom.id, amount: money(100, "ARS") }),
    ).toThrow(/no existe/);
    for (const amount of [
      money(100, "USD"),
      money(0, "ARS"),
      money(-1, "ARS"),
      { minor: 1.5, currency: "ARS" as const },
    ]) {
      expect(() =>
        catalogPayment(catalog, { paymentMethodId: custom.id, amount, reference: "QR-123" }),
      ).toThrow();
    }
  });

  it("valida también las copias históricas, la clasificación y la moneda", () => {
    const p = catalogPayment(addPaymentMethod([], custom), {
      paymentMethodId: custom.id,
      amount: money(100, "ARS"),
      reference: "QR-123",
    });
    for (const invalid of [
      { method: "card" },
      { amount: money(100, "USD") },
      { reference: undefined },
      { paymentMethod: { ...p.paymentMethod, id: "invalid" } },
      { paymentMethod: { ...p.paymentMethod, legacyMethod: "cash" } },
      { paymentMethod: { ...p.paymentMethod, allowsChange: true } },
    ]) {
      expect(paymentSchema.safeParse({ ...p, ...invalid }).success).toBe(false);
    }
  });

  it("cierra una venta VE con pago móvil en VES y efectivo USD conservando la tasa", () => {
    const catalog = defaultPaymentMethods("VE");
    const mobile = methodNamed(catalog, "Pago móvil");
    const cash = methodNamed(catalog, "Efectivo en dólares");
    const rate = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" });
    const sale = closeSale(cart("USD"), [
      catalogPayment(catalog, {
        paymentMethodId: mobile.id,
        amount: money(18250, "VES"),
        exchangeRate: rate,
        reference: "123456",
      }),
      catalogPayment(catalog, { paymentMethodId: cash.id, amount: money(1000, "USD") }),
    ]);
    expect(sale.change?.amount).toEqual(money(500, "USD"));
    expect(sale.payments[0]?.method).toBe("mobile_payment");
    expect(sale.payments[0]?.exchangeRate).toEqual(rate);
    expect(paymentSchema.parse(JSON.parse(JSON.stringify(sale.payments[0])))).toEqual(
      sale.payments[0],
    );
  });

  it("respeta si el efectivo permite vuelto y no lo devuelve desde una tarjeta o billetera", () => {
    const catalog = defaultPaymentMethods("AR");
    const cash = methodNamed(catalog, "Efectivo");
    const input = { paymentMethodId: cash.id, amount: money(1200, "ARS") };
    expect(closeSale(cart("ARS"), [catalogPayment(catalog, input)]).change?.amount).toEqual(
      money(200, "ARS"),
    );
    const noChange = paymentMethodCatalogSchema.parse(
      catalog.map((method) => ({ ...method, allowsChange: false })),
    );
    expect(() => closeSale(cart("ARS"), [catalogPayment(noChange, input)])).toThrow(
      expect.objectContaining({ code: "CHANGE_WITHOUT_CASH" }),
    );
    for (const name of ["Débito", "Billetera / QR"]) {
      const method = methodNamed(catalog, name);
      const p = catalogPayment(catalog, {
        paymentMethodId: method.id,
        amount: money(1200, "ARS"),
        reference: "123456",
      });
      expect(() => closeSale(cart("ARS"), [p])).toThrow(
        expect.objectContaining({ code: "CHANGE_WITHOUT_CASH" }),
      );
    }
  });
});
