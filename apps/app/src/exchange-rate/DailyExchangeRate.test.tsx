import { exchangeRate } from "@mostrador-libre/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { SaleDialog } from "../sale/SaleDialog";
import { DailyExchangeRateContext, type DailyExchangeRateState } from "./DailyExchangeRate";
import { todayIsoDate } from "./exchange-rate-form";

const state: DailyExchangeRateState = {
  loading: false,
  error: false,
  current: {
    id: "019b1b9e-2000-7000-8000-000000000001",
    exchangeRate: exchangeRate({
      from: "USD",
      to: "VES",
      rate: "36.5",
      effectiveAt: todayIsoDate(),
    }),
    createdBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
};

function dialog(value?: DailyExchangeRateState) {
  return renderToStaticMarkup(
    <DailyExchangeRateContext value={value}>
      <SaleDialog title={messages.checkout.title} onCancel={() => {}}>
        {null}
      </SaleDialog>
    </DailyExchangeRateContext>,
  );
}

describe("tasa del encabezado compartida con los diálogos de VE", () => {
  it("muestra la misma tasa arriba del contenido de cobro o cantidad", () => {
    const html = dialog(state);
    expect(html).toContain('class="store-rate-dialog"');
    expect(html).toContain("1 USD = 36.5 VES");
    expect(html.indexOf("1 USD = 36.5 VES")).toBeLessThan(
      html.indexOf(`<h2>${messages.checkout.title}</h2>`),
    );
    expect(dialog()).not.toContain(messages.exchangeRate.title);
  });
  it("distingue carga, error y ausencia sin presentar la tasa como vigente", () => {
    expect(dialog({ ...state, loading: true })).toContain(messages.exchangeRate.loading);
    const failed = dialog({ ...state, error: true });
    expect(failed).toContain(messages.exchangeRate.errors.load);
    expect(failed).not.toContain("1 USD = 36.5 VES");
    expect(dialog({ ...state, current: undefined })).toContain(messages.exchangeRate.notLoaded);
  });
});
