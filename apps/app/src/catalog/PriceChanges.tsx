import {
  formatMoney,
  type PriceChange,
  type PriceRounding,
  type Product,
} from "@mostrador-libre/core";
import { applyPriceChanges, type Database } from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { useMemo, useRef, useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { parsePercentageField, priceChangesFor, roundingOptions } from "./price-change-form";

interface PriceChangesProps {
  database: Database;
  /** Todo el catálogo activo. */
  products: readonly Product[];
  /** La selección actual (el catálogo filtrado por la búsqueda). */
  selection: readonly Product[];
  onDone(message: string): void;
  onCancel(): void;
}

export function PriceChanges({
  database,
  products,
  selection,
  onDone,
  onCancel,
}: PriceChangesProps) {
  const t = messages.priceChanges;
  const { locale, baseCurrency } = useStoreConfiguration();
  const [percentage, setPercentage] = useState("");
  const [rounding, setRounding] = useState<PriceRounding>({ mode: "none" });
  const [scope, setScope] = useState<"all" | "selection">("selection");
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [applyError, setApplyError] = useState<string>();

  const parsed = parsePercentageField(percentage, locale);
  const scopeProducts = scope === "all" ? products : selection;

  const preview = useMemo(() => {
    if (!("data" in parsed)) return undefined;
    const result = priceChangesFor(scopeProducts, parsed.data, rounding);
    return "changes" in result ? result.changes : result;
  }, [scopeProducts, parsed, rounding]);

  const nameById = useMemo(
    () => new Map(scopeProducts.map((product) => [product.id, product.name])),
    [scopeProducts],
  );

  const changes: PriceChange[] | undefined =
    preview === undefined ? undefined : Array.isArray(preview) ? preview : undefined;
  const computeError = preview !== undefined && !Array.isArray(preview) ? preview.error : undefined;

  async function confirm() {
    if (locked.current || !changes || changes.length === 0) return;
    locked.current = true;
    setPending(true);
    setApplyError(undefined);
    try {
      await applyPriceChanges(database, changes);
      onDone(t.applied);
    } catch {
      setApplyError(t.errors.apply);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <section className="showcase-panel" aria-labelledby="price-changes-title">
      <h2 id="price-changes-title">{t.title}</h2>
      <p className="showcase-description">{t.description}</p>
      <Alert tone="warning" title={t.notPersisted} />
      {applyError && <Alert tone="danger" title={applyError} />}
      <div className="grid min-w-0 gap-5">
        <Field
          label={t.percentage}
          hint={t.percentageHint}
          inputMode="decimal"
          value={percentage}
          onChange={(event) => setPercentage(event.target.value)}
          error={"data" in parsed ? "" : parsed.error}
          autoFocus
        />
        <div className="ml-field">
          <label htmlFor="price-changes-rounding">{t.rounding}</label>
          <select
            id="price-changes-rounding"
            className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            value={rounding.mode === "none" ? "none" : String(rounding.minor)}
            onChange={(event) => {
              const option = roundingOptions(baseCurrency, locale).find((candidate) =>
                candidate.value.mode === "none"
                  ? event.target.value === "none"
                  : candidate.value.mode === "multiple" &&
                    String(candidate.value.minor) === event.target.value,
              );
              setRounding(option?.value ?? { mode: "none" });
            }}
          >
            {roundingOptions(baseCurrency, locale).map((option) => (
              <option
                key={option.value.mode === "none" ? "none" : option.value.minor}
                value={option.value.mode === "none" ? "none" : String(option.value.minor)}
              >
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="ml-field">
          <label htmlFor="price-changes-scope">{t.scope}</label>
          <select
            id="price-changes-scope"
            className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            value={scope}
            onChange={(event) => setScope(event.target.value === "all" ? "all" : "selection")}
          >
            <option value="selection">{t.scopeSelection}</option>
            <option value="all">{t.scopeAll}</option>
          </select>
        </div>
      </div>
      {computeError && <Alert tone="danger" title={computeError} />}
      {changes && changes.length > 0 && (
        <>
          <h3>{t.preview}</h3>
          <p role="status">
            {changes.length} · {t.oldPrice} → {t.newPrice}
          </p>
          <ul>
            {changes.map((change) => (
              <li key={change.productId}>
                {nameById.get(change.productId) ?? change.productId}:{" "}
                {formatMoney(change.from, locale)} → {formatMoney(change.to, locale)}
              </li>
            ))}
          </ul>
        </>
      )}
      {changes && changes.length === 0 && <p role="status">{t.noProducts}</p>}
      <div className="showcase-button-row">
        <Button
          type="button"
          disabled={pending || !changes || changes.length === 0}
          onClick={confirm}
        >
          {pending ? t.applying : t.confirm}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </section>
  );
}
