import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { StoreConfigurationContext } from "../store/StoreConfiguration";
import { argentinaConfiguration } from "../store/test-fixtures";
import { PriceChanges } from "./PriceChanges";

describe("pantalla de actualizar precios", () => {
  const database = createDatabase({ execute: async () => ({}), select: async () => [] });
  const html = renderToStaticMarkup(
    <StoreConfigurationContext value={argentinaConfiguration}>
      <PriceChanges
        database={database}
        products={[]}
        selection={[]}
        onDone={() => {}}
        onCancel={() => {}}
      />
    </StoreConfigurationContext>,
  );

  it("muestra el título, el porcentaje y las opciones de redondeo", () => {
    expect(html).toContain(messages.priceChanges.title);
    expect(html).toContain(messages.priceChanges.percentage);
    expect(html).toContain(messages.priceChanges.roundingNone);
    expect(html).toContain(messages.priceChanges.scopeSelection);
  });

  it("avisa que el guardado en bloque todavía no persiste", () => {
    expect(html).toContain(messages.priceChanges.notPersisted);
  });

  it("no muestra la vista previa antes de escribir un porcentaje", () => {
    expect(html).not.toContain(messages.priceChanges.preview);
  });
});
