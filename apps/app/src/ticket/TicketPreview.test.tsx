import { formatMoney, money } from "@mostrador-libre/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { StoreConfigurationContext } from "../store/StoreConfiguration";
import { argentinaConfiguration, venezuelaConfiguration } from "../store/test-fixtures";
import { sampleSale, sampleStore } from "./sample-sale";
import { TicketPreview } from "./TicketPreview";

describe("vista previa del ticket", () => {
  const html = renderToStaticMarkup(
    <StoreConfigurationContext value={argentinaConfiguration}>
      <TicketPreview sale={sampleSale()} store={sampleStore} />
    </StoreConfigurationContext>,
  );

  it("muestra la leyenda de comprobante no fiscal y los datos del comercio", () => {
    expect(html).toContain(messages.ticket.nonFiscal);
    expect(html).toContain(sampleStore.name);
    expect(html).toContain(sampleStore.address ?? "");
  });

  it("ofrece cambiar el ancho e imprimir", () => {
    expect(html).toContain(messages.ticket.width58);
    expect(html).toContain(messages.ticket.width80);
    expect(html).toContain(messages.ticket.print);
    expect(html).toContain(`aria-label="${messages.ticket.title}"`);
  });

  it("abre por defecto en 80 mm", () => {
    expect(html).toContain('class="ticket ticket-80"');
  });
  it.each([argentinaConfiguration, venezuelaConfiguration])(
    "usa el formato regional configurado en $country",
    (configuration) => {
      const html = renderToStaticMarkup(
        <StoreConfigurationContext value={configuration}>
          <TicketPreview
            sale={sampleSale(configuration.baseCurrency)}
            store={{ name: configuration.name }}
          />
        </StoreConfigurationContext>,
      );
      expect(html).toContain(configuration.name);
      expect(html).toContain(
        formatMoney(money(770, configuration.baseCurrency), configuration.locale),
      );
    },
  );
});
