import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { sampleSale, sampleStore } from "./sample-sale";
import { TicketPreview } from "./TicketPreview";

describe("vista previa del ticket", () => {
  const html = renderToStaticMarkup(<TicketPreview sale={sampleSale()} store={sampleStore} />);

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
});
