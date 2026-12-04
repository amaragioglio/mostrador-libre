import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { messages } from "./i18n";

describe("acceso al mostrador", () => {
  const database = createDatabase({ select: async () => [], transaction: async () => [] });
  const html = renderToStaticMarkup(<App database={database} />);

  it("pide autenticación antes del catálogo y conserva el tema", () => {
    expect(html).toContain(messages.users.loading);
    expect(html).not.toContain(messages.catalog.create);
    expect(html).toContain('data-slot="button"');
    expect(html).toContain('aria-label="Cambiar modo de color"');
  });

  it("anuncia la carga sin mostrar datos ficticios", () => {
    expect(html).toContain(messages.users.loading);
    expect(html).toContain('role="status"');
    expect(html).not.toContain(messages.showcase.demoHint);
  });
});
