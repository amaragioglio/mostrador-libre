import {
  addLine,
  addScaleLine,
  type Cart,
  type CartLine,
  cartTotal,
  changeLineQuantity,
  emptyCart,
  formatMoney,
  formatQuantityValue,
  lineTotal,
  PAYMENT_METHODS,
  type PaymentMethod,
  type Product,
  type Quantity,
  removeLine,
  SaleError,
  type ScaleBarcode,
} from "@mostrador-libre/core";
import { type Database, listActiveProducts, uuidv7 } from "@mostrador-libre/db";
import { Alert, Button, Field, ProductCard } from "@mostrador-libre/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { CheckoutDialog } from "./CheckoutDialog";
import { QuantityDialog } from "./QuantityDialog";
import { SaleDialog } from "./SaleDialog";
import { parseSaleSearch, resolveSaleProduct, resolveScaleSale, saleMatches } from "./search";
import "./sale.css";

export function SaleScreen({ database, active }: { database: Database; active: boolean }) {
  const t = messages.sale;
  const { locale: catalogLocale, baseCurrency } = useStoreConfiguration();
  const [products, setProducts] = useState<Product[]>();
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<Cart>(() => emptyCart(baseCurrency));
  const [error, setError] = useState<string>();
  const [enabledMethods, setEnabledMethods] = useState<readonly PaymentMethod[]>(PAYMENT_METHODS);
  const [dialog, setDialog] = useState<"clear" | "checkout" | null>(null);
  const [quantityTarget, setQuantityTarget] = useState<{ product?: Product; line?: CartLine }>();
  const search = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const focusSearch = useCallback(() => {
    search.current?.focus();
    search.current?.select();
  }, []);
  const load = useCallback(() => {
    const request = ++latest.current;
    setLoadError(false);
    listActiveProducts(database).then(
      (items) => {
        if (request === latest.current) setProducts(items);
      },
      () => {
        if (request === latest.current) setLoadError(true);
      },
    );
  }, [database]);
  useEffect(() => {
    if (active) load();
    return () => {
      latest.current++;
    };
  }, [active, load]);
  useEffect(() => {
    if (!active || dialog || quantityTarget) return;
    focusSearch();
    const focus = () => focusSearch();
    const pointer = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest("input,select,a")) focus();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("pointerup", pointer);
    return () => {
      window.removeEventListener("focus", focus);
      document.removeEventListener("pointerup", pointer);
    };
  }, [active, dialog, quantityTarget, focusSearch]);
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      if (dialog || quantityTarget || event.repeat) return;
      if (event.key === "F2" || event.key === "Escape") {
        event.preventDefault();
        if (cart.lines.length) setDialog(event.key === "F2" ? "checkout" : "clear");
        else focusSearch();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active, cart, dialog, quantityTarget, focusSearch]);

  function add(product: Product, quantity: Quantity) {
    try {
      const next = addLine(cart.lines.length ? cart : emptyCart(product.price.currency), {
        id: uuidv7(),
        product,
        quantity,
      });
      cartTotal(next); // Detecta desbordes antes de reemplazar el carrito válido.
      setCart(next);
      setQuery("");
      setError(undefined);
      setQuantityTarget(undefined);
    } catch {
      setError(t.errors.add);
    }
    focusSearch();
  }
  function applyScaleLine(product: Product, scale: ScaleBarcode) {
    setError(undefined);
    if (cart.lines.length && cart.currency !== product.price.currency) {
      setError(t.errors.currency);
      focusSearch();
      return;
    }
    try {
      const next = addScaleLine(cart.lines.length ? cart : emptyCart(product.price.currency), {
        id: uuidv7(),
        product,
        scale,
      });
      cartTotal(next); // Detecta desbordes antes de reemplazar el carrito válido.
      setCart(next);
      setQuery("");
      setQuantityTarget(undefined);
    } catch (error) {
      setError(scaleError(error));
    }
    focusSearch();
  }
  function scaleError(error: unknown): string {
    if (error instanceof SaleError) {
      if (error.code === "SCALE_WEIGHT_UNIT_MISMATCH") return t.errors.scaleWeightUnit;
      if (error.code === "SCALE_AMOUNT_NO_PRICE") return t.errors.scalePrice;
    }
    return t.errors.add;
  }
  function choose(product: Product, quantity: Quantity) {
    setError(undefined);
    if (cart.lines.length && cart.currency !== product.price.currency) {
      setError(t.errors.currency);
      focusSearch();
      return;
    }
    if (product.saleUnit !== "unit") {
      setQuantityTarget({ product });
      return;
    }
    add(product, quantity);
  }
  function submitSearch() {
    const scaleResult = resolveScaleSale(products ?? [], query);
    if (scaleResult.status === "ok") {
      applyScaleLine(scaleResult.product, scaleResult.scale);
      return;
    }
    if (scaleResult.status === "invalid") {
      setError(t.errors.scale);
      focusSearch();
      return;
    }
    if (scaleResult.status === "missing") {
      setError(t.errors.match);
      focusSearch();
      return;
    }
    const parsed = parseSaleSearch(query);
    if (!parsed) {
      setError(t.errors.search);
      focusSearch();
      return;
    }
    const product = resolveSaleProduct(products ?? [], parsed.query, catalogLocale);
    if (!product) {
      setError(t.errors.match);
      focusSearch();
      return;
    }
    choose(product, parsed.quantity);
  }
  const matches = saleMatches(products ?? [], query, catalogLocale);
  return (
    <div data-testid="sale" hidden={!active}>
      <div className="showcase-intro">
        <h1>{t.title}</h1>
        <p className="showcase-description">{t.description}</p>
      </div>
      <div className="showcase-grid">
        <section className="showcase-panel" aria-label={t.products}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch();
            }}
          >
            <Field
              ref={search}
              label={t.search}
              hint={t.searchHint}
              placeholder={t.searchPlaceholder}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setError(undefined);
              }}
            />
          </form>
          {error && <Alert tone="danger" title={error} />}
          {loadError ? (
            <>
              <Alert tone="danger" title={messages.catalog.errors.load} />
              <Button
                onClick={() => {
                  load();
                  focusSearch();
                }}
              >
                {messages.catalog.retry}
              </Button>
            </>
          ) : !products ? (
            <p role="status">{messages.catalog.loading}</p>
          ) : matches.length === 0 ? (
            <p role="status">{messages.catalog.noResults}</p>
          ) : (
            <div className="showcase-product-grid">
              {matches.map((product) => (
                <ProductCard
                  key={product.id}
                  name={product.name}
                  code={product.barcode ?? ""}
                  unit={messages.catalog.units[product.saleUnit]}
                  price={`${formatMoney(product.price, catalogLocale)} · ${product.price.currency}`}
                  onClick={() => {
                    const parsed = parseSaleSearch(query || product.barcode || product.name);
                    if (!parsed) {
                      setError(t.errors.search);
                      focusSearch();
                      return;
                    }
                    choose(product, parsed.quantity);
                  }}
                />
              ))}
            </div>
          )}
        </section>
        <section className="showcase-panel" aria-label={t.cart}>
          <h2>{t.cart}</h2>
          {cart.lines.length === 0 && <p>{t.empty}</p>}
          <ol className="sale-lines">
            {cart.lines.map((line) => (
              <li key={line.id}>
                <strong>{line.productName}</strong>
                <span>
                  {formatQuantityValue(line.quantity, catalogLocale)} ·{" "}
                  {messages.catalog.units[line.quantity.unit]}
                </span>
                <span>{formatMoney(lineTotal(line), catalogLocale)}</span>
                <div className="showcase-button-row">
                  {/* Una etiqueta con importe fija el total: su cantidad no se edita. */}
                  {!line.fixedTotal && (
                    <Button variant="outline" onClick={() => setQuantityTarget({ line })}>
                      {t.editQuantity}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setCart(removeLine(cart, line.id));
                      focusSearch();
                    }}
                  >
                    {t.remove}
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <div className="showcase-total">
            <p>
              {t.total} · {cart.currency}
            </p>
            <output className="showcase-amount" aria-label={t.total}>
              {formatMoney(cartTotal(cart), catalogLocale)}
            </output>
            <Button disabled={!cart.lines.length} onClick={() => setDialog("checkout")}>
              {t.charge}
            </Button>
            <Button
              variant="outline"
              disabled={!cart.lines.length}
              onClick={() => setDialog("clear")}
            >
              {t.clear}
            </Button>
            <p className="showcase-hint">{t.shortcuts}</p>
          </div>
        </section>
      </div>
      {quantityTarget && (
        <QuantityDialog
          name={quantityTarget.product?.name ?? quantityTarget.line?.productName ?? ""}
          unit={quantityTarget.product?.saleUnit ?? quantityTarget.line?.quantity.unit ?? "unit"}
          initial={
            quantityTarget.line
              ? formatQuantityValue(quantityTarget.line.quantity, catalogLocale)
              : ""
          }
          onCancel={() => setQuantityTarget(undefined)}
          onConfirm={(quantity) => {
            if (quantityTarget.product) add(quantityTarget.product, quantity);
            else if (quantityTarget.line) {
              try {
                const next = changeLineQuantity(cart, quantityTarget.line.id, quantity);
                cartTotal(next);
                setCart(next);
                setQuantityTarget(undefined);
                setError(undefined);
              } catch (error) {
                setError(
                  error instanceof SaleError && error.code === "FIXED_TOTAL_LINE"
                    ? t.errors.fixedTotalLine
                    : t.errors.add,
                );
              }
            }
          }}
        />
      )}
      {dialog === "clear" && (
        <SaleDialog title={t.clearTitle} onCancel={() => setDialog(null)}>
          <p>{t.clearHint}</p>
          <Button
            variant="destructive"
            onClick={() => {
              setCart(emptyCart(baseCurrency));
              setDialog(null);
              setQuery("");
              setError(undefined);
            }}
          >
            {t.confirmClear}
          </Button>
          <Button variant="outline" onClick={() => setDialog(null)}>
            {t.back}
          </Button>
        </SaleDialog>
      )}
      {dialog === "checkout" && (
        <CheckoutDialog
          database={database}
          cart={cart}
          enabledMethods={enabledMethods}
          onMethodsChange={setEnabledMethods}
          onCancel={() => setDialog(null)}
          onNewSale={() => {
            setCart(emptyCart(baseCurrency));
            setQuery("");
            setError(undefined);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
