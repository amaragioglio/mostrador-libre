import { canPerform, formatMoney, type Product } from "@mostrador-libre/core";
import {
  type Authentication,
  type Database,
  listActiveProducts,
  type UserSession,
} from "@mostrador-libre/db";
import { Alert, Button, Field, ProductCard } from "@mostrador-libre/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { CatalogImport } from "./CatalogImport";
import { PriceChanges } from "./PriceChanges";
import { ProductEditor } from "./ProductEditor";
import { filterProducts } from "./product-form";

export function Catalog({
  database,
  authentication,
  session,
}: {
  database: Database;
  authentication: Authentication;
  session: UserSession;
}) {
  const t = messages.catalog;
  const { locale: catalogLocale } = useStoreConfiguration();
  const canManage = canPerform(session.user, "product.manage");
  const [products, setProducts] = useState<Product[]>();
  const [error, setError] = useState(false);
  const latest = useRef(0);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<{ product?: Product } | null>(null);
  const [feedback, setFeedback] = useState<string>();
  const [importer, setImporter] = useState(false);
  const [priceChanger, setPriceChanger] = useState(false);

  const load = useCallback(() => {
    const request = ++latest.current;
    setError(false);
    listActiveProducts(database).then(
      (items) => {
        if (request === latest.current) setProducts(items);
      },
      () => {
        if (request === latest.current) setError(true);
      },
    );
  }, [database]);

  useEffect(() => {
    load();
    return () => {
      latest.current++;
    };
  }, [load]);

  const visible = filterProducts(products ?? [], query, catalogLocale);
  return (
    <div data-testid="catalog">
      <div className="showcase-intro">
        <h1>{t.title}</h1>
        <p className="showcase-description">
          {canManage ? t.description : messages.users.readOnlyCatalog}
        </p>
      </div>
      {feedback && <Alert tone="success" title={feedback} className="mb-6" />}
      <div className="showcase-grid">
        <section className="showcase-panel" aria-labelledby="catalog-list-title">
          <h2 id="catalog-list-title">{t.activeProducts}</h2>
          <Field
            label={t.search}
            placeholder={t.searchPlaceholder}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {canManage && (
            <>
              <Button
                disabled={!products || editor !== null || importer || priceChanger}
                onClick={() => {
                  setFeedback(undefined);
                  setEditor({});
                }}
              >
                {t.create}
              </Button>
              <Button
                variant="outline"
                disabled={!products || editor !== null || importer || priceChanger}
                onClick={() => {
                  setFeedback(undefined);
                  setImporter(true);
                }}
              >
                {messages.catalogImport.open}
              </Button>
              <Button
                variant="outline"
                disabled={!products || editor !== null || importer || priceChanger}
                onClick={() => {
                  setFeedback(undefined);
                  setPriceChanger(true);
                }}
              >
                {messages.priceChanges.open}
              </Button>
            </>
          )}
          {error ? (
            <>
              <Alert tone="danger" title={t.errors.load} />
              <Button variant="outline" onClick={load}>
                {t.retry}
              </Button>
            </>
          ) : !products ? (
            <p role="status">{t.loading}</p>
          ) : visible.length === 0 ? (
            <p role="status">
              {products.length === 0
                ? canManage
                  ? t.empty
                  : messages.users.emptyCatalog
                : t.noResults}
            </p>
          ) : (
            <div className="showcase-product-grid">
              {visible.map((product) => (
                <ProductCard
                  key={product.id}
                  name={product.name}
                  code={product.barcode ?? ""}
                  price={`${formatMoney(product.price, catalogLocale)} · ${product.price.currency}`}
                  unit={t.units[product.saleUnit]}
                  readOnly={!canManage}
                  disabled={editor !== null || importer || priceChanger}
                  onClick={() => {
                    setFeedback(undefined);
                    setEditor({ product });
                  }}
                />
              ))}
            </div>
          )}
        </section>
        {editor && canManage && (
          <ProductEditor
            database={database}
            authorize={() =>
              authentication.authorize(session, "product.manage").then(() => undefined)
            }
            product={editor.product}
            onCancel={() => setEditor(null)}
            onDone={(product, message) => {
              setProducts((current) =>
                [
                  ...(current ?? []).filter((item) => item.id !== product.id),
                  ...(product.active ? [product] : []),
                ].sort((a, b) => a.name.localeCompare(b.name, catalogLocale)),
              );
              setEditor(null);
              setQuery("");
              setFeedback(message);
            }}
          />
        )}
        {importer && canManage && (
          <CatalogImport
            database={database}
            onCancel={() => setImporter(false)}
            onDone={(message) => {
              setImporter(false);
              setQuery("");
              setFeedback(message);
              load();
            }}
          />
        )}
        {priceChanger && canManage && (
          <PriceChanges
            database={database}
            products={products ?? []}
            selection={visible}
            onCancel={() => setPriceChanger(false)}
            onDone={(message) => {
              setPriceChanger(false);
              setQuery("");
              setFeedback(message);
              load();
            }}
          />
        )}
      </div>
    </div>
  );
}
