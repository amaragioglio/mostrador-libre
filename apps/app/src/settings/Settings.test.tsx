import { type BusinessType, FEATURES, type Product } from "@mostrador-libre/core";
import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { ProductEditor } from "../catalog/ProductEditor";
import { appFeatureCatalog, StoreFeaturesValueProvider } from "../features/StoreFeatures";
import { StoreConfigurationContext } from "../store/StoreConfiguration";
import { argentinaConfiguration } from "../store/test-fixtures";
import { Settings } from "./Settings";

const database = createDatabase({ execute: async () => ({}), select: async () => [] });
const t = messages.features;

function renderSettings(
  overrides: Record<string, boolean> = {},
  businessType: BusinessType = "general",
) {
  const configuration = { ...argentinaConfiguration, businessType };
  return renderToStaticMarkup(
    <StoreFeaturesValueProvider
      configuration={configuration}
      overrides={overrides}
      onRemember={() => {}}
    >
      <Settings
        database={database}
        configuration={configuration}
        authorize={async () => {}}
        onConfigurationChange={() => {}}
      />
    </StoreFeaturesValueProvider>,
  );
}

function switchFor(html: string, featureId: string): string {
  const id = `feature-${featureId.replace(".", "-")}`;
  return html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] ?? "";
}

describe("Ajustes: funciones del comercio", () => {
  it("muestra el rubro y todas las funciones del catálogo con sus textos", () => {
    const html = renderSettings();
    expect(html).toContain(t.title);
    expect(html).toContain(t.businessTypes.general);
    expect(html).toContain(t.hint);
    for (const feature of appFeatureCatalog.features) {
      expect(html).toContain(t.items[feature.id]?.name);
      expect(switchFor(html, feature.id)).toContain('role="switch"');
    }
  });

  it("refleja el valor por defecto del rubro y lo que eligió el dueño", () => {
    expect(switchFor(renderSettings(), FEATURES.scaleBarcodes)).not.toContain('checked=""');
    expect(switchFor(renderSettings({}, "greengrocer"), FEATURES.scaleBarcodes)).toContain(
      'checked=""',
    );
    expect(switchFor(renderSettings({ [FEATURES.credit]: false }), FEATURES.credit)).not.toContain(
      'checked=""',
    );
  });

  it("una función bloqueada por otra apagada se deshabilita y dice qué necesita", () => {
    const html = renderSettings({ [FEATURES.saleByWeight]: false, [FEATURES.scaleBarcodes]: true });
    expect(switchFor(html, FEATURES.scaleBarcodes)).toContain('disabled=""');
    expect(html).toContain(
      t.requires.replace("{features}", t.items[FEATURES.saleByWeight]?.name ?? ""),
    );
  });

  it("avisa cuáles funciones todavía no están en la app", () => {
    const html = renderSettings();
    const comingSoon = html.split(t.comingSoon).length - 1;
    expect(comingSoon).toBe(appFeatureCatalog.features.length - 1);
  });
});

describe("cada función del catálogo tiene sus textos", () => {
  it.each(appFeatureCatalog.features.map((feature) => feature.id))("%s", (featureId) => {
    expect(t.items[featureId]?.name).toBeTruthy();
    expect(t.items[featureId]?.description).toBeTruthy();
  });
});

describe("venta por peso en el editor de productos", () => {
  const kgProduct: Product = {
    id: "019b1b9e-2000-7000-8000-000000000002",
    name: "Tomate",
    barcode: null,
    saleUnit: "kg",
    price: { minor: 250000, currency: "ARS" },
    active: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  function renderEditor(overrides: Record<string, boolean>, product?: Product) {
    return renderToStaticMarkup(
      <StoreConfigurationContext value={argentinaConfiguration}>
        <StoreFeaturesValueProvider
          configuration={argentinaConfiguration}
          overrides={overrides}
          onRemember={() => {}}
        >
          <ProductEditor
            database={database}
            authorize={async () => {}}
            product={product}
            onDone={() => {}}
            onCancel={() => {}}
          />
        </StoreFeaturesValueProvider>
      </StoreConfigurationContext>,
    );
  }
  const units = (html: string) =>
    [
      ...(html.match(/<select[^>]*id="product-unit"[^>]*>(.*?)<\/select>/)?.[1] ?? "").matchAll(
        /value="([^"]+)"/g,
      ),
    ].map((match) => match[1]);

  it("prendida: se puede elegir unidad, kilo o litro", () => {
    expect(units(renderEditor({}))).toEqual(["unit", "kg", "l"]);
  });

  it("apagada: un producto nuevo solo se vende por unidad", () => {
    expect(units(renderEditor({ [FEATURES.saleByWeight]: false }))).toEqual(["unit"]);
  });

  it("apagada: un producto que ya es por kilo conserva su unidad", () => {
    expect(units(renderEditor({ [FEATURES.saleByWeight]: false }, kgProduct))).toEqual([
      "unit",
      "kg",
    ]);
  });
});
