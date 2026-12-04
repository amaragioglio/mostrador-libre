import type { StoreConfiguration } from "@mostrador-libre/core";

export const argentinaConfiguration: StoreConfiguration = {
  id: "019b1b9e-2000-7000-8000-000000000001",
  name: "Almacén Sur",
  country: "AR",
  baseCurrency: "ARS",
  secondaryCurrency: null,
  locale: "es-AR",
  businessType: "general",
};
export const venezuelaConfiguration: StoreConfiguration = {
  ...argentinaConfiguration,
  name: "Abasto Norte",
  country: "VE",
  baseCurrency: "USD",
  secondaryCurrency: "VES",
  locale: "es-VE",
};
