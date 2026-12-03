import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { messages } from "./i18n";

describe("pantalla de catálogo", () => {
  const database = createDatabase({ select: async () => [], transaction: async () => [] });
  const html = renderToStaticMarkup(<App database={database} />);

  it("abre el catálogo con los componentes compartidos y conserva el tema", () => {
    expect(html).toContain(messages.catalog.title);
    expect(html).toContain(messages.catalog.create);
    expect(html).toContain('data-slot="button"');
    expect(html).toContain('type="search"');
    expect(html).toContain('aria-label="Cambiar modo de color"');
  });

  it("anuncia la carga sin mostrar datos ficticios", () => {
    expect(html).toContain(messages.catalog.loading);
    expect(html).toContain('role="status"');
    expect(html).not.toContain(messages.showcase.demoHint);
  });
});
