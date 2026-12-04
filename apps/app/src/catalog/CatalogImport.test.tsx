import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { StoreConfigurationContext } from "../store/StoreConfiguration";
import { argentinaConfiguration } from "../store/test-fixtures";
import { CatalogImport } from "./CatalogImport";

describe("pantalla de importar catálogo", () => {
  const database = createDatabase({ select: async () => [], transaction: async () => [] });
  const html = renderToStaticMarkup(
    <StoreConfigurationContext value={argentinaConfiguration}>
      <CatalogImport database={database} onDone={() => {}} onCancel={() => {}} />
    </StoreConfigurationContext>,
  );

  it("muestra el título, la plantilla y el selector de archivo", () => {
    expect(html).toContain(messages.catalogImport.title);
    expect(html).toContain(messages.catalogImport.downloadTemplate);
    expect(html).toContain(messages.catalogImport.cancel);
    expect(html).toContain('type="file"');
  });

  it("no muestra la vista previa antes de elegir un archivo", () => {
    expect(html).not.toContain(messages.catalogImport.previewTitle);
    expect(html).not.toContain(messages.catalogImport.import);
  });
});
