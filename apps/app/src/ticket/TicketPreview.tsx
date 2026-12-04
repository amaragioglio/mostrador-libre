import {
  buildTicket,
  type Sale,
  type TicketLine,
  type TicketStore,
  type TicketWidth,
} from "@mostrador-libre/core";
import { Button } from "@mostrador-libre/ui";
import { useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";

function TicketLineView({ line }: { line: TicketLine }) {
  if (line.type === "divider") {
    return <div className="ticket-divider" aria-hidden="true" />;
  }
  if (line.type === "text") {
    return <div className={`ticket-text ticket-text-${line.align}`}>{line.text}</div>;
  }
  return (
    <div className="ticket-row">
      <span>{line.left}</span>
      <span>{line.right}</span>
    </div>
  );
}

// Clave estable por contenido (la leyenda se repite, así que se cuenta cuántas
// veces apareció para no colisionar): la lista es inmutable y no se reordena.
function ticketKeys(lines: readonly TicketLine[]): string[] {
  const counts = new Map<string, number>();
  return lines.map((line) => {
    const base =
      line.type === "divider"
        ? "divider"
        : line.type === "text"
          ? `text:${line.align}:${line.text}`
          : `row:${line.left}:${line.right}`;
    const count = (counts.get(base) ?? 0) + 1;
    counts.set(base, count);
    return `${base}#${count}`;
  });
}

export function TicketPreview({ sale, store }: { sale: Sale; store: TicketStore }) {
  const t = messages.ticket;
  const { locale: ticketLocale } = useStoreConfiguration();
  const [width, setWidth] = useState<TicketWidth>(80);

  const ticket = buildTicket(
    sale,
    store,
    {
      nonFiscal: t.nonFiscal,
      total: t.total,
      change: t.change,
      paymentMethods: t.payments,
      units: t.units,
    },
    { width, locale: ticketLocale },
  );
  const lineKeys = ticketKeys(ticket.lines);

  return (
    <div data-testid="ticket-preview">
      <div className="ticket-toolbar">
        <p className="showcase-hint">{t.demoHint}</p>
        <div className="showcase-button-row">
          <Button
            variant={width === 58 ? "default" : "outline"}
            aria-pressed={width === 58}
            onClick={() => setWidth(58)}
          >
            {t.width58}
          </Button>
          <Button
            variant={width === 80 ? "default" : "outline"}
            aria-pressed={width === 80}
            onClick={() => setWidth(80)}
          >
            {t.width80}
          </Button>
          <Button onClick={() => window.print()}>{t.print}</Button>
        </div>
      </div>
      <div className="ticket-print-area">
        <div className={`ticket ticket-${width}`} role="document" aria-label={t.title}>
          {ticket.lines.map((line, index) => (
            <TicketLineView key={lineKeys[index]} line={line} />
          ))}
        </div>
      </div>
    </div>
  );
}
