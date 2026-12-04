import { BUSINESS_TYPES, type BusinessType, type StoreConfiguration } from "@mostrador-libre/core";
import {
  AuthenticationError,
  type Database,
  setStoreBusinessType,
  setStoreFeature,
} from "@mostrador-libre/db";
import { Alert } from "@mostrador-libre/ui";
import { useRef, useState } from "react";
import { messages } from "@/i18n";
import { AVAILABLE_FEATURES, useFeatureSettings } from "../features/StoreFeatures";

function featureText(featureId: string) {
  return messages.features.items[featureId] ?? { name: featureId, description: "" };
}

/**
 * Ajustes del comercio: rubro y funciones (ADR 0008). Solo el dueño llega aquí,
 * y cada cambio vuelve a comprobar el permiso antes de escribir.
 */
export function Settings({
  database,
  configuration,
  authorize,
  onConfigurationChange,
}: {
  database: Database;
  configuration: StoreConfiguration;
  authorize(): Promise<void>;
  onConfigurationChange(value: StoreConfiguration): void;
}) {
  const t = messages.features;
  const { features, remember } = useFeatureSettings();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const locked = useRef(false);

  async function save(write: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError(undefined);
    setSaved(false);
    try {
      await authorize();
      await write();
      setSaved(true);
    } catch (cause) {
      setError(
        cause instanceof AuthenticationError ? messages.users.errors.forbidden : t.errors.save,
      );
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <section className="showcase-panel mx-auto max-w-2xl" aria-labelledby="settings-title">
      <h2 id="settings-title">{t.title}</h2>
      <p>{t.hint}</p>
      {error && <Alert tone="danger" title={error} />}
      <p role="status" aria-live="polite">
        {saved && !pending ? t.saved : ""}
      </p>
      <fieldset disabled={pending} className="m-0 grid min-w-0 gap-6 border-0 p-0">
        <div className="ml-field">
          <label htmlFor="store-business-type">{t.businessType}</label>
          <select
            id="store-business-type"
            aria-describedby="store-business-type-hint"
            className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            value={configuration.businessType}
            onChange={(event) => {
              const businessType = event.target.value as BusinessType;
              void save(async () => {
                await setStoreBusinessType(database, businessType);
                onConfigurationChange({ ...configuration, businessType });
              });
            }}
          >
            {BUSINESS_TYPES.map((businessType) => (
              <option key={businessType} value={businessType}>
                {t.businessTypes[businessType]}
              </option>
            ))}
          </select>
          <p id="store-business-type-hint">{t.businessTypeHint}</p>
        </div>
        <h3>{t.listTitle}</h3>
        <ul className="m-0 grid list-none gap-4 p-0">
          {features.states.map((state) => {
            const text = featureText(state.id);
            const inputId = `feature-${state.id.replace(".", "-")}`;
            const blocked = state.blockedBy.length > 0;
            return (
              <li key={state.id} className="grid gap-1">
                <label htmlFor={inputId} className="flex min-h-12 items-center gap-3 font-semibold">
                  <input
                    id={inputId}
                    type="checkbox"
                    role="switch"
                    className="size-6"
                    checked={state.enabled}
                    aria-checked={state.enabled}
                    disabled={blocked}
                    aria-describedby={`${inputId}-hint`}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      void save(async () => {
                        await setStoreFeature(database, { featureId: state.id, enabled });
                        remember(state.id, enabled);
                      });
                    }}
                  />
                  {text.name}
                </label>
                <p id={`${inputId}-hint`} className="m-0">
                  {text.description}
                  {blocked &&
                    ` ${t.requires.replace(
                      "{features}",
                      state.blockedBy.map((id) => featureText(id).name).join(", "),
                    )}`}
                  {!AVAILABLE_FEATURES.has(state.id) && ` ${t.comingSoon}`}
                </p>
              </li>
            );
          })}
        </ul>
      </fieldset>
    </section>
  );
}
