import { describe, expect, it } from "vitest";
import {
  activatePaymentMethod,
  activePaymentMethods,
  addPaymentMethod,
  type CustomPaymentMethodInput,
  catalogPaymentMethodSchema,
  customPaymentMethodInputSchema,
  deactivatePaymentMethod,
  defaultPaymentMethods,
  findPaymentMethod,
  paymentMethodCatalogSchema,
} from "../index";

const custom: CustomPaymentMethodInput = {
  id: "019b1b9e-2000-7000-8000-000000000099",
  name: " Mercado Pago QR ",
  type: "wallet",
  currency: "ARS",
  allowsChange: false,
  requiresReference: true,
};

describe("medios de pago por país", () => {
  it("AR ofrece efectivo, débito, crédito, transferencia y QR en pesos, sin pago móvil", () => {
    const methods = defaultPaymentMethods("AR");
    expect(methods.map((method) => [method.name, method.type, method.currency])).toEqual([
      ["Efectivo", "cash", "ARS"],
      ["Débito", "card", "ARS"],
      ["Crédito", "card", "ARS"],
      ["Transferencia", "transfer", "ARS"],
      ["Billetera / QR", "wallet", "ARS"],
    ]);
    expect(methods.some((method) => method.legacyMethod === "mobile_payment")).toBe(false);
  });

  it("VE distingue efectivo en VES y USD, pago móvil, tarjetas, transferencia y Zelle", () => {
    const methods = defaultPaymentMethods("VE");
    expect(methods.map((method) => [method.name, method.type, method.currency])).toEqual([
      ["Efectivo en bolívares", "cash", "VES"],
      ["Efectivo en dólares", "cash", "USD"],
      ["Débito", "card", "VES"],
      ["Crédito", "card", "VES"],
      ["Transferencia", "transfer", "VES"],
      ["Pago móvil", "transfer", "VES"],
      ["Zelle", "transfer", "USD"],
    ]);
    expect(methods.find((method) => method.name === "Pago móvil")?.legacyMethod).toBe(
      "mobile_payment",
    );
    expect(methods.find((method) => method.name === "Zelle")?.legacyMethod).toBe("zelle");
  });

  it.each(["AR", "VE"] as const)(
    "%s tiene IDs v7 estables, campos completos y reglas explícitas",
    (country) => {
      const methods = defaultPaymentMethods(country);
      expect(defaultPaymentMethods(country)).toEqual(methods);
      expect(paymentMethodCatalogSchema.safeParse(methods).success).toBe(true);
      expect(methods.every((method) => method.active)).toBe(true);
      for (const method of methods) {
        expect(method.allowsChange).toBe(method.type === "cash");
        expect(method.requiresReference).toBe(
          method.type === "transfer" || method.type === "wallet",
        );
      }
    },
  );

  it("los IDs no se repiten entre países y rechaza países desconocidos", () => {
    const methods = [...defaultPaymentMethods("AR"), ...defaultPaymentMethods("VE")];
    expect(new Set(methods.map((method) => method.id)).size).toBe(methods.length);
    expect(() => defaultPaymentMethods("US" as "AR")).toThrow();
  });
});

describe("configuración del catálogo del comercio", () => {
  it.each(["AR", "VE"] as const)("desactiva y reactiva en %s sin borrar ni mutar", (country) => {
    const original = defaultPaymentMethods(country);
    const target = original[0];
    if (!target) throw new Error("Falta el medio de prueba");
    const disabled = deactivatePaymentMethod(original, target.id);
    expect(disabled).toHaveLength(original.length);
    expect(findPaymentMethod(disabled, target.id)).toEqual({ ...target, active: false });
    expect(activePaymentMethods(disabled).some((method) => method.id === target.id)).toBe(false);
    expect(activatePaymentMethod(disabled, target.id)).toEqual(original);
    expect(deactivatePaymentMethod(disabled, target.id)).toEqual(disabled);
    expect(activatePaymentMethod(original, target.id)).toEqual(original);
    expect(findPaymentMethod(original, target.id)?.active).toBe(true);
    expect(defaultPaymentMethods(country)).toEqual(original);
    expect(Object.isFrozen(disabled)).toBe(true);
    expect(Object.isFrozen(findPaymentMethod(disabled, target.id))).toBe(true);
    expect(Object.isFrozen(activePaymentMethods(disabled))).toBe(true);
  });

  it("agrega QR propio sin modificar los defaults y permite desactivarlo", () => {
    const original = defaultPaymentMethods("AR");
    const updated = addPaymentMethod(original, custom);
    expect(updated).toHaveLength(original.length + 1);
    expect(findPaymentMethod(updated, custom.id)).toEqual({
      ...custom,
      name: "Mercado Pago QR",
      legacyMethod: "other",
      active: true,
    });
    expect(findPaymentMethod(original, custom.id)).toBeUndefined();
    expect(findPaymentMethod(deactivatePaymentMethod(updated, custom.id), custom.id)?.name).toBe(
      "Mercado Pago QR",
    );
  });

  it.each(["cash", "card", "transfer", "wallet", "other"] as const)(
    "clasifica un medio propio de tipo %s",
    (type) => {
      const methods = addPaymentMethod([], {
        ...custom,
        type,
        name: "Biopago",
        currency: "VES",
        allowsChange: type === "cash",
      });
      expect(methods[0]?.legacyMethod).toBe(type === "wallet" ? "other" : type);
    },
  );

  it.each([
    { id: "medio-1" },
    { id: "550e8400-e29b-41d4-a716-446655440000" },
    { name: "  " },
    { name: "a".repeat(121) },
    { type: "unknown" },
    { currency: "XYZ" },
    { allowsChange: "false" },
    { requiresReference: undefined },
    { type: "wallet", allowsChange: true },
  ])("rechaza datos inválidos al agregar: %j", (invalid) => {
    expect(() =>
      addPaymentMethod([], { ...custom, ...invalid } as CustomPaymentMethodInput),
    ).toThrow();
    expect(customPaymentMethodInputSchema.safeParse({ ...custom, ...invalid }).success).toBe(false);
  });

  it("rechaza IDs repetidos aunque el medio anterior esté desactivado", () => {
    const catalog = deactivatePaymentMethod(addPaymentMethod([], custom), custom.id);
    expect(() => addPaymentMethod(catalog, custom)).toThrow(/identificador/);
    expect(paymentMethodCatalogSchema.safeParse([...catalog, ...catalog]).success).toBe(false);
  });

  it("valida catálogos recibidos y no fabrica medios al activar o desactivar", () => {
    expect(() => activatePaymentMethod([], custom.id)).toThrow(/no existe/);
    expect(() => deactivatePaymentMethod([], custom.id)).toThrow(/no existe/);
    expect(() => activatePaymentMethod([], "inválido")).toThrow();
    expect(() => findPaymentMethod([], "inválido")).toThrow();
    expect(findPaymentMethod([], custom.id)).toBeUndefined();
    const invalid = [{ ...custom, active: "sí" }];
    expect(paymentMethodCatalogSchema.safeParse(invalid).success).toBe(false);
    expect(
      catalogPaymentMethodSchema.safeParse({ ...custom, active: true, legacyMethod: "cash" })
        .success,
    ).toBe(false);
  });
});
