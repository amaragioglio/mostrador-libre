import { describe, expect, it } from "vitest";
import { storeConfigurationInputSchema, storeConfigurationSchema } from "./store-configuration";

const argentina = {
  name: " Almacén Sur ",
  country: "AR",
  baseCurrency: "ARS",
  secondaryCurrency: null,
  locale: "es-AR",
};
const venezuela = {
  name: "Abasto Norte",
  country: "VE",
  baseCurrency: "USD",
  secondaryCurrency: "VES",
  locale: "es-VE",
};

describe("configuración del comercio", () => {
  it("valida AR sin moneda secundaria y VE con dos monedas", () => {
    expect(storeConfigurationInputSchema.parse(argentina)).toEqual({
      ...argentina,
      name: "Almacén Sur",
    });
    expect(storeConfigurationInputSchema.parse(venezuela)).toEqual(venezuela);
    expect(
      storeConfigurationInputSchema.parse({
        ...venezuela,
        baseCurrency: "VES",
        secondaryCurrency: "USD",
      }).baseCurrency,
    ).toBe("VES");
    expect(
      storeConfigurationInputSchema.parse({ ...venezuela, secondaryCurrency: null })
        .secondaryCurrency,
    ).toBeNull();
  });
  it.each([
    { name: "  " },
    { name: "a".repeat(121) },
    { country: "US" },
    { baseCurrency: "XYZ" },
    { secondaryCurrency: "XYZ" },
    { secondaryCurrency: "ARS" },
    { locale: "es-VE" },
    { locale: "es" },
    { secondaryCurrency: undefined },
  ])("rechaza una configuración inválida: %j", (invalid) => {
    expect(storeConfigurationInputSchema.safeParse({ ...argentina, ...invalid }).success).toBe(
      false,
    );
  });
  it("exige UUID v7 y conserva las validaciones al leer", () => {
    expect(storeConfigurationSchema.safeParse({ ...argentina, id: "1" }).success).toBe(false);
    expect(
      storeConfigurationSchema.safeParse({
        ...venezuela,
        id: "019b1b9e-2000-7000-8000-000000000001",
        locale: "es-AR",
      }).success,
    ).toBe(false);
  });
});
