import { createDatabase } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { ExchangeRatePanel } from "./ExchangeRatePanel";

describe("pantalla de tasa del día", () => {
  const database = createDatabase({ select: async () => [], transaction: async () => [] });
  const html = renderToStaticMarkup(<ExchangeRatePanel database={database} />);

  it("muestra el título, las monedas y el campo de tasa", () => {
    expect(html).toContain(messages.exchangeRate.title);
    expect(html).toContain(messages.exchangeRate.from);
    expect(html).toContain(messages.exchangeRate.to);
    expect(html).toContain(messages.exchangeRate.rate);
    expect(html).toContain(messages.exchangeRate.save);
  });

  it("anuncia la carga sin dar por cargada la tasa", () => {
    expect(html).toContain(messages.exchangeRate.loading);
    expect(html).toContain('role="status"');
    expect(html).not.toContain(messages.exchangeRate.current);
  });
});
