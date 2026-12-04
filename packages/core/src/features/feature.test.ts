import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES } from "../settings/store-configuration";
import { CORE_FEATURES, FEATURES } from "./core-features";
import {
  defineFeatureCatalog,
  FeatureCatalogError,
  type FeatureDefinition,
  resolveFeatures,
  storeFeatureSchema,
  UnknownFeatureError,
} from "./feature";

const catalog = defineFeatureCatalog(CORE_FEATURES);
const general = (overrides: Record<string, boolean> = {}) =>
  resolveFeatures(catalog, { businessType: "general", overrides });

describe("catálogo de funciones del núcleo", () => {
  it("trae las funciones iniciales del issue #73", () => {
    expect(catalog.features.map((feature) => feature.id)).toEqual(Object.values(FEATURES));
  });

  it("los códigos de balanza necesitan la venta por peso", () => {
    expect(catalog.get(FEATURES.scaleBarcodes).requires).toEqual([FEATURES.saleByWeight]);
  });

  it("los valores por defecto cambian según el rubro", () => {
    expect(general().isEnabled(FEATURES.scaleBarcodes)).toBe(false);
    for (const businessType of ["greengrocer", "butcher"] as const) {
      const features = resolveFeatures(catalog, { businessType, overrides: {} });
      expect(features.isEnabled(FEATURES.scaleBarcodes)).toBe(true);
      expect(features.isEnabled(FEATURES.lowStockAlert)).toBe(false);
    }
  });

  it("lo que la app ya hace viene prendido en todos los rubros", () => {
    for (const businessType of BUSINESS_TYPES) {
      const features = resolveFeatures(catalog, { businessType, overrides: {} });
      expect(features.isEnabled(FEATURES.saleByWeight)).toBe(true);
    }
  });
});

describe("resolveFeatures", () => {
  it("lo que eligió el dueño gana sobre el valor por defecto", () => {
    const features = general({ [FEATURES.credit]: false, [FEATURES.expenses]: true });
    expect(features.isEnabled(FEATURES.credit)).toBe(false);
    expect(features.isEnabled(FEATURES.expenses)).toBe(true);
    expect(features.state(FEATURES.credit)).toMatchObject({ overridden: true, selected: false });
    expect(features.state(FEATURES.cashSessions)).toMatchObject({ overridden: false });
  });

  it("apagar una dependencia bloquea a las que la usan sin perder lo elegido", () => {
    const off = general({ [FEATURES.scaleBarcodes]: true, [FEATURES.saleByWeight]: false });
    expect(off.isEnabled(FEATURES.scaleBarcodes)).toBe(false);
    expect(off.state(FEATURES.scaleBarcodes)).toMatchObject({
      selected: true,
      blockedBy: [FEATURES.saleByWeight],
    });
    const backOn = general({ [FEATURES.scaleBarcodes]: true, [FEATURES.saleByWeight]: true });
    expect(backOn.isEnabled(FEATURES.scaleBarcodes)).toBe(true);
    expect(backOn.state(FEATURES.scaleBarcodes).blockedBy).toEqual([]);
  });

  it("las dependencias indirectas también bloquean", () => {
    const chain = defineFeatureCatalog([
      { id: "a.one", description: "", defaultEnabled: false },
      { id: "a.two", description: "", defaultEnabled: true, requires: ["a.one"] },
      { id: "a.three", description: "", defaultEnabled: true, requires: ["a.two"] },
    ]);
    const features = resolveFeatures(chain, { businessType: "general", overrides: {} });
    expect(features.state("a.three").blockedBy).toEqual(["a.one"]);
    expect(features.isEnabled("a.three")).toBe(false);
  });

  it("un id que no existe es un error, no un apagado silencioso", () => {
    expect(() => general().isEnabled("sale.byWieght")).toThrow(UnknownFeatureError);
  });

  it("ignora elecciones guardadas de funciones que ya no existen", () => {
    const features = general({ "butcher.cuts": true });
    expect(features.states.map((state) => state.id)).not.toContain("butcher.cuts");
  });

  it("no toma propiedades heredadas como elecciones del dueño", () => {
    const overrides = Object.create({ [FEATURES.credit]: false }) as Record<string, boolean>;
    expect(general(overrides).isEnabled(FEATURES.credit)).toBe(true);
  });
});

describe("módulos de rubro", () => {
  const greengrocerFeatures: FeatureDefinition[] = [
    {
      id: "greengrocer.quickKeys",
      description: "Teclas rápidas de frutas y verduras.",
      defaultEnabled: false,
      defaultsByBusinessType: { greengrocer: true },
      requires: [FEATURES.saleByWeight],
    },
  ];

  it("suman sus funciones al catálogo sin tocar el núcleo", () => {
    const withModule = defineFeatureCatalog([...CORE_FEATURES, ...greengrocerFeatures]);
    const features = resolveFeatures(withModule, { businessType: "greengrocer", overrides: {} });
    expect(features.isEnabled("greengrocer.quickKeys")).toBe(true);
    expect(
      resolveFeatures(withModule, {
        businessType: "greengrocer",
        overrides: { [FEATURES.saleByWeight]: false },
      }).isEnabled("greengrocer.quickKeys"),
    ).toBe(false);
  });

  it("no pueden repetir un id del núcleo", () => {
    expect(() =>
      defineFeatureCatalog([
        ...CORE_FEATURES,
        { id: FEATURES.credit, description: "", defaultEnabled: true },
      ]),
    ).toThrow(/repetida/);
  });
});

describe("defineFeatureCatalog valida al arrancar", () => {
  it.each([
    ["sin espacio de nombres", [{ id: "credit", description: "", defaultEnabled: true }]],
    ["con mayúscula inicial", [{ id: "Sale.x", description: "", defaultEnabled: true }]],
    [
      "dependencia que no existe",
      [{ id: "a.one", description: "", defaultEnabled: true, requires: ["a.missing"] }],
    ],
    [
      "ciclo",
      [
        { id: "a.one", description: "", defaultEnabled: true, requires: ["a.two"] },
        { id: "a.two", description: "", defaultEnabled: true, requires: ["a.one"] },
      ],
    ],
    [
      "depende de sí misma",
      [{ id: "a.one", description: "", defaultEnabled: true, requires: ["a.one"] }],
    ],
  ])("rechaza %s", (_name, definitions: FeatureDefinition[]) => {
    expect(() => defineFeatureCatalog(definitions)).toThrow(FeatureCatalogError);
  });

  it("el catálogo no se puede modificar después", () => {
    expect(Object.isFrozen(catalog.features)).toBe(true);
    expect(Object.isFrozen(catalog.get(FEATURES.scaleBarcodes).requires)).toBe(true);
  });
});

describe("storeFeatureSchema", () => {
  it("valida id y valor", () => {
    expect(storeFeatureSchema.parse({ featureId: "credit.accounts", enabled: false })).toEqual({
      featureId: "credit.accounts",
      enabled: false,
    });
    expect(storeFeatureSchema.safeParse({ featureId: "x", enabled: true }).success).toBe(false);
    expect(storeFeatureSchema.safeParse({ featureId: "a.b", enabled: 1 }).success).toBe(false);
  });
});
