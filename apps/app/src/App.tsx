import { formatMoney, money } from "@mostrador-libre/core";
import { Alert, Button, Field, NumericKeypad, ProductCard } from "@mostrador-libre/ui";
import { useState } from "react";
import { messages } from "@/i18n";

const prices = [money(125000, "ARS"), money(240000, "ARS")] as const;
const total = formatMoney(money(365000, "ARS"), "es-AR");

export function App() {
  const t = messages.showcase;
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );
  const [value, setValue] = useState("0");
  const [selected, setSelected] = useState<string | null>(null);
  const [charged, setCharged] = useState(false);
  const [variant, setVariant] = useState<string | null>(null);

  return (
    <div className={`showcase ${theme}`}>
      <header className="showcase-header">
        <div className="showcase-brand">
          <span className="showcase-logo" aria-hidden="true">
            {t.brandMark}
          </span>
          <span>{t.brand}</span>
        </div>
        <Button
          variant="outline"
          aria-label={t.theme}
          aria-pressed={theme === "dark"}
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          <span aria-hidden="true">{theme === "light" ? "◐" : "☀"}</span>
          {theme === "light" ? t.dark : t.light}
        </Button>
      </header>
      <main className="showcase-main">
        <div className="showcase-intro">
          <p className="showcase-eyebrow">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p className="showcase-description">{t.description}</p>
        </div>
        <div className="showcase-demo-note">
          <span className="showcase-pill">{t.demo}</span>
          <p>{t.demoHint}</p>
        </div>
        <div className="showcase-grid">
          <section className="showcase-panel showcase-products" aria-labelledby="products-title">
            <div className="showcase-section-heading">
              <span>{t.productsNumber}</span>
              <h2 id="products-title">{t.productsTitle}</h2>
            </div>
            <p className="showcase-hint">{t.productsHint}</p>
            <Field
              label={t.search}
              placeholder={t.searchPlaceholder}
              hint={t.searchHint}
              type="search"
            />
            <div className="showcase-product-grid">
              {t.products.map((product, index) => (
                <ProductCard
                  key={product.code}
                  name={product.name}
                  price={formatMoney(prices[index] ?? prices[0], "es-AR")}
                  unit={product.unit}
                  code={product.code}
                  aria-pressed={selected === product.name}
                  onClick={() => setSelected(selected === product.name ? null : product.name)}
                />
              ))}
            </div>
            <p className="showcase-selection" role="status">
              {selected ? `${t.selected} ${selected}` : t.noSelection}
            </p>
            <div className="showcase-total">
              <div className="showcase-section-heading">
                <span>{t.amountNumber}</span>
                <h2>{t.amountTitle}</h2>
              </div>
              <p>{t.total}</p>
              <strong className="showcase-amount">{total}</strong>
              <p className="showcase-hint">{t.currency}</p>
              <Button size="lg" onClick={() => setCharged(true)}>
                {t.charge}
                <span aria-hidden="true">→</span>
              </Button>
              {charged && (
                <Alert title={t.chargeFeedback} tone="success">
                  {t.chargeHint}
                </Alert>
              )}
            </div>
          </section>
          <section className="showcase-panel" aria-labelledby="keypad-title">
            <div className="showcase-section-heading">
              <span>{t.quantityNumber}</span>
              <h2 id="keypad-title">{t.quantityTitle}</h2>
            </div>
            <p className="showcase-hint">{t.quantityHint}</p>
            <div className="showcase-quantity">
              <label htmlFor="quantity-value">{t.quantity}</label>
              <output id="quantity-value" aria-live="polite">
                {value}
              </output>
            </div>
            <NumericKeypad label={t.keypad} value={value} onValueChange={setValue} />
          </section>
        </div>
        <section className="showcase-panel showcase-buttons" aria-labelledby="buttons-title">
          <div className="showcase-section-heading">
            <span>{t.buttonsNumber}</span>
            <h2 id="buttons-title">{t.buttonsTitle}</h2>
          </div>
          <p className="showcase-hint">{t.buttonsHint}</p>
          <div className="showcase-button-row">
            {(
              [
                ["default", t.primary],
                ["secondary", t.secondary],
                ["outline", t.outline],
                ["ghost", t.ghost],
                ["destructive", t.destructive],
              ] as const
            ).map(([buttonVariant, label]) => (
              <Button key={buttonVariant} variant={buttonVariant} onClick={() => setVariant(label)}>
                {label}
              </Button>
            ))}
            <Button disabled size="sm">
              {t.disabled}
            </Button>
          </div>
          {variant && (
            <p role="status">
              {t.buttonFeedback} {variant}
            </p>
          )}
        </section>
        <div className="showcase-grid showcase-bottom-grid">
          <section className="showcase-panel" aria-labelledby="fields-title">
            <div className="showcase-section-heading">
              <span>{t.fieldsNumber}</span>
              <h2 id="fields-title">{t.fieldsTitle}</h2>
            </div>
            <Field
              label={t.fieldLabel}
              defaultValue="ALM-"
              hint={t.fieldHint}
              error={t.fieldError}
            />
            <Field label={t.disabledField} value={t.disabledValue} disabled />
          </section>
          <section className="showcase-panel" aria-labelledby="alerts-title">
            <div className="showcase-section-heading">
              <span>{t.alertsNumber}</span>
              <h2 id="alerts-title">{t.alertsTitle}</h2>
            </div>
            {(["info", "success", "warning", "danger"] as const).map((tone) => (
              <Alert key={tone} tone={tone} title={t.alerts[tone].title}>
                {t.alerts[tone].body}
              </Alert>
            ))}
          </section>
        </div>
      </main>
      <footer className="showcase-footer">
        <p>{t.footer}</p>
        <p>{t.footerDetail}</p>
      </footer>
    </div>
  );
}
