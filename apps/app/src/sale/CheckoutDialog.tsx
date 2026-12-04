import {
  type Cart,
  type CurrencyCode,
  cartTotal,
  closeSale,
  currencyCodeSchema,
  type ExchangeRate,
  formatMoney,
  money,
  PAYMENT_METHODS,
  type Payment,
  type PaymentMethod,
  paymentBalance,
  paymentValue,
  rateLinks,
  remainingPaymentAmount,
  type Sale,
  SUPPORTED_CURRENCIES,
} from "@mostrador-libre/core";
import { type Database, getExchangeRateForDate, uuidv7 } from "@mostrador-libre/db";
import { Alert, Button, Field, NumericKeypad } from "@mostrador-libre/ui";
import { useEffect, useRef, useState } from "react";
import { messages } from "@/i18n";
import { isToday } from "../exchange-rate/exchange-rate-form";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { amountInput, checkoutError, parsePayment, quickAmounts, submitCheckout } from "./checkout";
import { SaleDialog } from "./SaleDialog";

export function CheckoutDialog({
  database,
  cart,
  enabledMethods,
  onMethodsChange,
  onCancel,
  onNewSale,
}: {
  database: Database;
  cart: Cart;
  enabledMethods: readonly PaymentMethod[];
  onMethodsChange: (methods: PaymentMethod[]) => void;
  onCancel: () => void;
  onNewSale: () => void;
}) {
  const t = messages.checkout;
  const { locale: catalogLocale } = useStoreConfiguration();
  const [payments, setPayments] = useState<(Payment & { id: string })[]>([]);
  const [method, setMethod] = useState<PaymentMethod>(enabledMethods[0] ?? "cash");
  const [currencyRequest, setCurrencyRequest] = useState<{ currency: CurrencyCode }>({
    currency: cart.currency,
  });
  const currency = currencyRequest.currency;
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState<ExchangeRate | null>(null);
  const [rateState, setRateState] = useState<"loading" | "ready" | "missing" | "error">("ready");
  const [changeCurrency, setChangeCurrency] = useState<CurrencyCode>(cart.currency);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ sale: Sale; persisted: boolean }>();
  const locked = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const balance = paymentBalance(cart, payments);
  const foreign = currency !== cart.currency;
  const rateReady =
    !foreign ||
    (rateState === "ready" && rate !== null && rateLinks(rate, currency, cart.currency));

  useEffect(() => {
    const currency = currencyRequest.currency;
    let current = true;
    setRate(null);
    if (currency === cart.currency) {
      setRateState("ready");
      return;
    }
    setRateState("loading");
    const now = new Date();
    Promise.all([
      getExchangeRateForDate(database, cart.currency, currency, now),
      getExchangeRateForDate(database, currency, cart.currency, now),
    ]).then(
      (rates) => {
        if (!current) return;
        const saved = rates
          .filter((item) => item !== undefined)
          .sort(
            (a, b) =>
              b.exchangeRate.effectiveAt.localeCompare(a.exchangeRate.effectiveAt) ||
              b.id.localeCompare(a.id),
          )[0];
        if (saved && isToday(saved.exchangeRate.effectiveAt)) {
          setRate(saved.exchangeRate);
          setRateState("ready");
        } else setRateState("missing");
      },
      () => {
        if (current) setRateState("error");
      },
    );
    return () => {
      current = false;
    };
  }, [database, cart.currency, currencyRequest]);

  const changeCurrencies = [
    ...new Set([cart.currency, ...payments.map((item) => item.amount.currency)]),
  ];
  const changeRate =
    changeCurrency === cart.currency
      ? null
      : (payments.find((item) => item.amount.currency === changeCurrency)?.exchangeRate ?? null);
  const options = { changeCurrency, changeExchangeRate: changeRate };
  let preview: Sale | undefined;
  let previewError: string | undefined;
  try {
    preview = closeSale(cart, payments, options);
  } catch (error) {
    previewError = checkoutError(error);
  }

  function addPayment() {
    if (locked.current || !rateReady) return;
    const parsed = parsePayment(method, amount, currency, cart.currency, rate, catalogLocale);
    if (!parsed.success) {
      setError(t.errors.amount);
      input.current?.focus();
      return;
    }
    try {
      paymentValue(parsed.data, cart.currency);
      const next = [...payments, { ...parsed.data, id: uuidv7() }];
      paymentBalance(cart, next);
      setPayments(next);
      setAmount("");
      setError(undefined);
      input.current?.focus();
    } catch (error) {
      setError(checkoutError(error));
    }
  }
  function exact() {
    try {
      setAmount(amountInput(remainingPaymentAmount(cart, payments, currency, rate), catalogLocale));
      setError(undefined);
      input.current?.focus();
    } catch (error) {
      setError(checkoutError(error));
    }
  }
  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError(undefined);
    try {
      setResult(await submitCheckout(cart, payments, options));
    } catch {
      setError(t.errors.save);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <SaleDialog
      title={t.title}
      className={result ? "" : "sale-dialog-wide"}
      onCancel={() => {
        if (!locked.current) onCancel();
      }}
    >
      <Alert tone="warning" title={t.notPersisted} />
      {result ? (
        <>
          <h3>{t.calculated}</h3>
          <p>
            {t.total} · {result.sale.currency}
          </p>
          <output className="showcase-amount">
            {formatMoney(result.sale.total, catalogLocale)}
          </output>
          <p>
            {t.paid}: {formatMoney(result.sale.paid, catalogLocale)}
          </p>
          <p>
            {t.change} · {result.sale.change?.amount.currency ?? result.sale.currency}
          </p>
          <output aria-label={t.change} className="showcase-amount">
            {formatMoney(
              result.sale.change?.amount ?? money(0, result.sale.currency),
              catalogLocale,
            )}
          </output>
          <Button onClick={onNewSale}>{t.newSale}</Button>
          <Button variant="outline" onClick={onCancel}>
            {messages.sale.back}
          </Button>
        </>
      ) : (
        <div className="sale-checkout-grid">
          <div className="sale-checkout-column">
            <details>
              <summary>{t.configure}</summary>
              <fieldset disabled={pending} className="sale-methods">
                <legend>{t.availableMethods}</legend>
                {PAYMENT_METHODS.map((item) => (
                  <label key={item}>
                    <input
                      type="checkbox"
                      disabled={enabledMethods.length === 1 && enabledMethods.includes(item)}
                      checked={enabledMethods.includes(item)}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...enabledMethods, item]
                          : enabledMethods.filter((value) => value !== item);
                        if (!next.length) return;
                        onMethodsChange(next);
                        if (!next.includes(method)) setMethod(next[0] ?? "cash");
                      }}
                    />
                    {t.methods[item]}
                  </label>
                ))}
              </fieldset>
            </details>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                addPayment();
              }}
            >
              <div className="sale-payment-fields">
                <div className="ml-field">
                  <label htmlFor="payment-method">{t.method}</label>
                  <select
                    id="payment-method"
                    value={method}
                    disabled={pending}
                    onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                  >
                    {enabledMethods.map((item) => (
                      <option key={item} value={item}>
                        {t.methods[item]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ml-field">
                  <label htmlFor="payment-currency">{t.currency}</label>
                  <select
                    id="payment-currency"
                    value={currency}
                    disabled={pending}
                    onChange={(event) => {
                      setCurrencyRequest({
                        currency: currencyCodeSchema.parse(event.target.value),
                      });
                      setAmount("");
                      setError(undefined);
                    }}
                  >
                    {SUPPORTED_CURRENCIES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {foreign &&
                (rateState === "loading" ? (
                  <p role="status">{t.loadingRate}</p>
                ) : rateState === "error" ? (
                  <>
                    <Alert tone="danger" title={t.errors.loadRate} />
                    <Button onClick={() => setCurrencyRequest({ currency })}>
                      {messages.catalog.retry}
                    </Button>
                  </>
                ) : rate ? (
                  <Alert tone="info" title={t.rate}>
                    <p>
                      1 {rate.from} = {rate.rate} {rate.to} · {rate.effectiveAt}
                    </p>
                  </Alert>
                ) : (
                  <Alert tone="warning" title={t.errors.rate} />
                ))}
              <Field
                ref={input}
                label={t.amount}
                hint={t.amountHint}
                inputMode="decimal"
                value={amount}
                disabled={pending || !rateReady}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setError(undefined);
                }}
              />
              <div className="showcase-button-row">
                <Button
                  variant="secondary"
                  disabled={pending || !rateReady || balance.due.minor === 0}
                  onClick={exact}
                >
                  {t.exact}
                </Button>
                {method === "cash" &&
                  quickAmounts(currency, catalogLocale).map((value) => (
                    <Button
                      key={value.minor}
                      variant="outline"
                      disabled={pending || !rateReady}
                      onClick={() => {
                        setAmount(amountInput(value, catalogLocale));
                        input.current?.focus();
                      }}
                    >
                      {formatMoney(value, catalogLocale)}
                    </Button>
                  ))}
              </div>
              <Button type="submit" disabled={pending || !rateReady}>
                {t.addPayment}
              </Button>
            </form>
            <details>
              <summary>{t.keypad}</summary>
              <NumericKeypad
                label={t.keypad}
                value={amount}
                disabled={pending || !rateReady}
                onValueChange={(value) => {
                  setAmount(value);
                  input.current?.focus();
                }}
              />
            </details>
            {error && <Alert tone="danger" title={error} />}
          </div>
          <div className="sale-checkout-column">
            <p>
              {t.total} · {cart.currency}
            </p>
            <output className="showcase-amount">
              {formatMoney(cartTotal(cart), catalogLocale)}
            </output>
            <ol className="sale-lines" aria-label={t.payments}>
              {payments.map((item) => (
                <li key={item.id}>
                  <strong>{t.methods[item.method]}</strong>
                  <span>
                    {formatMoney(item.amount, catalogLocale)} · {item.amount.currency}
                  </span>
                  {item.exchangeRate && (
                    <small>
                      1 {item.exchangeRate.from} = {item.exchangeRate.rate} {item.exchangeRate.to}
                    </small>
                  )}
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      const next = payments.filter((payment) => payment.id !== item.id);
                      setPayments(next);
                      if (!next.some((payment) => payment.amount.currency === changeCurrency))
                        setChangeCurrency(cart.currency);
                      setError(undefined);
                      input.current?.focus();
                    }}
                  >
                    {t.removePayment}
                  </Button>
                </li>
              ))}
            </ol>
            <p>
              {t.paid}: {formatMoney(balance.paid, catalogLocale)}
            </p>
            <p>
              {t.due}: {formatMoney(balance.due, catalogLocale)}
            </p>
            <div className="ml-field">
              <label htmlFor="change-currency">{t.changeCurrency}</label>
              <select
                id="change-currency"
                value={changeCurrency}
                disabled={pending}
                onChange={(event) =>
                  setChangeCurrency(currencyCodeSchema.parse(event.target.value))
                }
              >
                {changeCurrencies.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            {preview ? (
              <>
                <p>
                  {t.change} · {changeCurrency}
                </p>
                <output aria-label={t.change} className="showcase-amount">
                  {formatMoney(preview.change?.amount ?? money(0, changeCurrency), catalogLocale)}
                </output>
              </>
            ) : (
              <p role="status">{previewError}</p>
            )}
            <Button disabled={pending || !preview} onClick={confirm}>
              {pending ? t.calculating : t.confirm}
            </Button>
            <Button variant="outline" disabled={pending} onClick={onCancel}>
              {messages.sale.back}
            </Button>
          </div>
        </div>
      )}
    </SaleDialog>
  );
}
