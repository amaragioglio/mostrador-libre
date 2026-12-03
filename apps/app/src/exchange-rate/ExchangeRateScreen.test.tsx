import type { Database } from "@mostrador-libre/db";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { ExchangeRateScreen } from "./ExchangeRateScreen";

// La pantalla solo toca la base en efectos y al guardar (que no corren en el
// render estático); con un stub alcanza para verificar la estructura.
const database = {} as Database;

describe("pantalla de la tasa del día", () => {
  const html = renderToStaticMarkup(<ExchangeRateScreen database={database} />);

  it("muestra el formulario para cargar la tasa", () => {
    expect(html).toContain(messages.exchangeRate.title);
    expect(html).toContain(messages.exchangeRate.fromLabel);
    expect(html).toContain(messages.exchangeRate.toLabel);
    expect(html).toContain(messages.exchangeRate.rateLabel);
    expect(html).toContain(messages.exchangeRate.dateLabel);
    expect(html).toContain(messages.exchangeRate.save);
  });

  it("ofrece las monedas de core y un campo de fecha", () => {
    expect(html).toContain("<select");
    expect(html).toContain(">USD</option>");
    expect(html).toContain(">VES</option>");
    expect(html).toContain('type="date"');
  });
});
