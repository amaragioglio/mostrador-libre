import {
  FEATURES,
  type Product,
  QUANTITY_UNITS,
  SUPPORTED_CURRENCIES,
} from "@mostrador-libre/core";
import {
  createProduct,
  type Database,
  DuplicateBarcodeError,
  deactivateProduct,
  ProductNotFoundError,
  updateProduct,
} from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { useRef, useState } from "react";
import { type Resolver, useForm } from "react-hook-form";
import { messages } from "@/i18n";
import { useFeatures } from "../features/StoreFeatures";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { type ProductFormValues, productFormValues, validateProductForm } from "./product-form";

const productResolver =
  (locale: string): Resolver<ProductFormValues> =>
  (values) => {
    const result = validateProductForm(values, locale);
    if (result.errors) {
      return {
        values: {},
        errors: Object.fromEntries(
          Object.entries(result.errors).map(([field, message]) => [
            field,
            { type: "validate", message },
          ]),
        ),
      };
    }
    return { values, errors: {} };
  };

interface ProductEditorProps {
  database: Database;
  authorize(): Promise<void>;
  product: Product | undefined;
  onDone(product: Product, message: string): void;
  onCancel(): void;
}

export function ProductEditor({
  database,
  authorize,
  product,
  onDone,
  onCancel,
}: ProductEditorProps) {
  const configuration = useStoreConfiguration();
  const sellsByWeight = useFeatures().isEnabled(FEATURES.saleByWeight);
  // Sin venta por peso se ocultan kilo y litro para productos nuevos; un producto
  // que ya es por peso conserva su unidad (ADR 0008: apagar no cambia datos).
  const units = QUANTITY_UNITS.filter(
    (unit) => sellsByWeight || unit === "unit" || unit === product?.saleUnit,
  );
  const t = messages.catalog;
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<ProductFormValues>({
    defaultValues: productFormValues(configuration, product),
    resolver: productResolver(configuration.locale),
  });

  async function mutate(action: "save" | "deactivate", values?: ProductFormValues) {
    if (locked.current || (action === "save" && confirming)) return;
    locked.current = true;
    setPending(true);
    setError(undefined);
    try {
      await authorize();
      if (action === "deactivate" && product) {
        const inactive = await deactivateProduct(database, product.id);
        onDone(inactive, t.deactivated);
      } else if (values) {
        const result = validateProductForm(values, configuration.locale);
        if (!result.data) return;
        const saved = product
          ? await updateProduct(database, product.id, result.data)
          : await createProduct(database, result.data);
        onDone(saved, product ? t.updated : t.created);
      }
    } catch (cause) {
      if (cause instanceof DuplicateBarcodeError) {
        setFieldError("barcode", { message: t.errors.duplicateBarcode }, { shouldFocus: true });
        setError(t.errors.duplicateBarcode);
      } else {
        setError(
          cause instanceof ProductNotFoundError
            ? t.errors.notFound
            : action === "deactivate"
              ? t.errors.deactivate
              : t.errors.save,
        );
      }
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <section className="showcase-panel" aria-labelledby="editor-title">
      <h2 id="editor-title">{product ? t.edit : t.create}</h2>
      {error && <Alert tone="danger" title={error} />}
      <form onSubmit={handleSubmit((values) => mutate("save", values))} noValidate>
        <fieldset disabled={pending} className="m-0 grid min-w-0 gap-6 border-0 p-0">
          <Field
            label={t.name}
            {...register("name")}
            error={errors.name?.message ?? ""}
            autoFocus
          />
          <Field
            label={t.barcode}
            hint={t.barcodeHint}
            {...register("barcode")}
            error={errors.barcode?.message ?? ""}
          />
          <div className="ml-field">
            <label htmlFor="product-unit">{t.saleUnit}</label>
            <select
              id="product-unit"
              {...register("saleUnit")}
              aria-invalid={Boolean(errors.saleUnit)}
              aria-describedby={errors.saleUnit ? "product-unit-error" : undefined}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {units.map((unit) => (
                <option key={unit} value={unit}>
                  {t.units[unit]}
                </option>
              ))}
            </select>
            {errors.saleUnit && <p id="product-unit-error">{errors.saleUnit.message}</p>}
          </div>
          <div className="ml-field">
            <label htmlFor="product-currency">{t.currency}</label>
            <select
              id="product-currency"
              {...register("currency")}
              aria-invalid={Boolean(errors.currency)}
              aria-describedby={errors.currency ? "product-currency-error" : undefined}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {SUPPORTED_CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
            {errors.currency && <p id="product-currency-error">{errors.currency.message}</p>}
          </div>
          <Field
            label={t.price}
            hint={t.priceHint}
            inputMode="decimal"
            {...register("price")}
            error={errors.price?.message ?? ""}
          />
          <div className="showcase-button-row">
            <Button type="submit" disabled={confirming}>
              {pending ? t.saving : t.save}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel}>
              {t.cancel}
            </Button>
            {product && !confirming && (
              <Button type="button" variant="destructive" onClick={() => setConfirming(true)}>
                {t.deactivate}
              </Button>
            )}
          </div>
          {confirming && (
            <>
              <Alert tone="warning" title={t.confirmTitle}>
                <p>{product?.name}</p>
                <p>{t.confirmHelp}</p>
              </Alert>
              <div className="showcase-button-row">
                <Button type="button" variant="destructive" onClick={() => mutate("deactivate")}>
                  {pending ? t.deactivating : t.confirmDeactivate}
                </Button>
                <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                  {t.keepProduct}
                </Button>
              </div>
            </>
          )}
        </fieldset>
      </form>
    </section>
  );
}
