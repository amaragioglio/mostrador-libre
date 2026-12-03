import {
  STORE_COUNTRIES,
  type StoreConfiguration,
  type StoreConfigurationInput,
  SUPPORTED_CURRENCIES,
  storeConfigurationInputSchema,
} from "@mostrador-libre/core";
import {
  createStoreConfiguration,
  type Database,
  getStoreConfiguration,
} from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { createContext, useContext, useRef, useState } from "react";
import { messages } from "@/i18n";

export const StoreConfigurationContext = createContext<StoreConfiguration | undefined>(undefined);
export function useStoreConfiguration(): StoreConfiguration {
  const configuration = useContext(StoreConfigurationContext);
  if (!configuration) throw new Error("Store configuration is required");
  return configuration;
}

export const initialStoreConfiguration: StoreConfigurationInput = {
  name: "",
  country: "AR",
  baseCurrency: "ARS",
  secondaryCurrency: null,
  locale: "es-AR",
};
export type StoreConfigurationErrors = Partial<Record<keyof StoreConfigurationInput, string>>;
export function configurationErrors(input: StoreConfigurationInput): StoreConfigurationErrors {
  const parsed = storeConfigurationInputSchema.safeParse(input);
  return parsed.success
    ? {}
    : Object.fromEntries(
        parsed.error.issues.map((issue) => [
          issue.path[0],
          messages.store.errors[issue.path[0] as keyof StoreConfigurationInput],
        ]),
      );
}

export function StoreConfigurationFields({
  value,
  onChange,
  errors,
}: {
  value: StoreConfigurationInput;
  onChange(value: StoreConfigurationInput): void;
  errors: StoreConfigurationErrors;
}) {
  const t = messages.store;
  return (
    <>
      <h2>{t.title}</h2>
      <Field
        label={t.name}
        autoFocus
        value={value.name}
        onChange={(event) => onChange({ ...value, name: event.target.value })}
        error={errors.name ?? ""}
      />
      <div className="ml-field">
        <label htmlFor="store-country">{t.country}</label>
        <select
          id="store-country"
          className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
          value={value.country}
          onChange={(event) => {
            const country = event.target.value === "VE" ? "VE" : "AR";
            onChange({
              ...value,
              country,
              locale: country === "VE" ? "es-VE" : "es-AR",
              baseCurrency: country === "VE" ? "USD" : "ARS",
              secondaryCurrency: country === "VE" ? "VES" : null,
            });
          }}
        >
          {STORE_COUNTRIES.map((country) => (
            <option key={country} value={country}>
              {t.countries[country]}
            </option>
          ))}
        </select>
      </div>
      <div className="ml-field">
        <label htmlFor="store-base-currency">{t.baseCurrency}</label>
        <select
          id="store-base-currency"
          className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
          value={value.baseCurrency}
          onChange={(event) =>
            onChange({
              ...value,
              baseCurrency: event.target.value as StoreConfigurationInput["baseCurrency"],
            })
          }
        >
          {SUPPORTED_CURRENCIES.map((currency) => (
            <option key={currency}>{currency}</option>
          ))}
        </select>
      </div>
      <div className="ml-field">
        <label htmlFor="store-secondary-currency">{t.secondaryCurrency}</label>
        <select
          id="store-secondary-currency"
          className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
          value={value.secondaryCurrency ?? ""}
          aria-invalid={Boolean(errors.secondaryCurrency)}
          onChange={(event) =>
            onChange({
              ...value,
              secondaryCurrency: event.target.value
                ? (event.target.value as StoreConfigurationInput["baseCurrency"])
                : null,
            })
          }
        >
          <option value="">{t.noSecondaryCurrency}</option>
          {SUPPORTED_CURRENCIES.map((currency) => (
            <option key={currency}>{currency}</option>
          ))}
        </select>
        {errors.secondaryCurrency && <p role="alert">{errors.secondaryCurrency}</p>}
      </div>
      <Field label={t.locale} value={value.locale} readOnly />
    </>
  );
}

/** Recupera instalaciones anteriores y un alta interrumpida después de crear el dueño. */
export function CompleteStoreConfiguration({
  database,
  onComplete,
}: {
  database: Database;
  onComplete(value: StoreConfiguration): void;
}) {
  const [value, setValue] = useState(initialStoreConfiguration);
  const [errors, setErrors] = useState<StoreConfigurationErrors>({});
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  return (
    <section className="showcase-panel mx-auto max-w-xl">
      <p>{messages.store.completeHint}</p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (locked.current) return;
          const parsed = storeConfigurationInputSchema.safeParse(value);
          if (!parsed.success) {
            setErrors(configurationErrors(value));
            return;
          }
          locked.current = true;
          setPending(true);
          setError(false);
          try {
            const existing = await getStoreConfiguration(database);
            onComplete(existing ?? (await createStoreConfiguration(database, parsed.data)));
          } catch {
            setError(true);
          } finally {
            locked.current = false;
            setPending(false);
          }
        }}
      >
        {error && <Alert tone="danger" title={messages.store.errors.save} />}
        <fieldset disabled={pending} className="grid min-w-0 gap-5 border-0 p-0">
          <StoreConfigurationFields value={value} onChange={setValue} errors={errors} />
          <Button type="submit">{pending ? messages.users.saving : messages.store.save}</Button>
        </fieldset>
      </form>
    </section>
  );
}
