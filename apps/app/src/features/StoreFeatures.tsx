import {
  CORE_FEATURES,
  defineFeatureCatalog,
  FEATURES,
  type ResolvedFeatures,
  resolveFeatures,
  type StoreConfiguration,
} from "@mostrador-libre/core";
import { type Database, listStoreFeatures } from "@mostrador-libre/db";
import { Alert, Button } from "@mostrador-libre/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { messages } from "@/i18n";

/**
 * Catálogo de la app (ADR 0008): el del núcleo más el de cada módulo de rubro,
 * p. ej. `defineFeatureCatalog([...CORE_FEATURES, ...greengrocerFeatures])`.
 */
export const appFeatureCatalog = defineFeatureCatalog(CORE_FEATURES);

/**
 * Funciones que la app ya tiene en pantalla. Las demás están en el catálogo y
 * el dueño puede elegirlas, pero Ajustes avisa que todavía no llegaron.
 * El issue que implementa una función suma su id aquí.
 */
export const AVAILABLE_FEATURES: ReadonlySet<string> = new Set([FEATURES.saleByWeight]);

interface StoreFeaturesValue {
  features: ResolvedFeatures;
  overrides: Readonly<Record<string, boolean>>;
  /** Después de guardar: actualiza la pantalla sin volver a leer la base. */
  remember(featureId: string, enabled: boolean): void;
}

export const StoreFeaturesContext = createContext<StoreFeaturesValue | undefined>(undefined);

function useStoreFeaturesValue(): StoreFeaturesValue {
  const value = useContext(StoreFeaturesContext);
  if (!value) throw new Error("Store features are required");
  return value;
}

/** Lo que usan las pantallas: `useFeatures().isEnabled(FEATURES.saleByWeight)`. */
export function useFeatures(): ResolvedFeatures {
  return useStoreFeaturesValue().features;
}

/** Solo para Ajustes. */
export function useFeatureSettings(): StoreFeaturesValue {
  return useStoreFeaturesValue();
}

export function StoreFeaturesValueProvider({
  configuration,
  overrides,
  onRemember,
  children,
}: {
  configuration: StoreConfiguration;
  overrides: Readonly<Record<string, boolean>>;
  onRemember(featureId: string, enabled: boolean): void;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({
      features: resolveFeatures(appFeatureCatalog, {
        businessType: configuration.businessType,
        overrides,
      }),
      overrides,
      remember: onRemember,
    }),
    [configuration.businessType, overrides, onRemember],
  );
  return <StoreFeaturesContext value={value}>{children}</StoreFeaturesContext>;
}

/** Lee lo que eligió el dueño y lo pone a disposición de toda la app. */
export function StoreFeaturesProvider({
  database,
  configuration,
  children,
}: {
  database: Database;
  configuration: StoreConfiguration;
  children: ReactNode;
}) {
  const [overrides, setOverrides] = useState<Readonly<Record<string, boolean>>>();
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const load = useCallback(() => {
    const request = ++generation.current;
    setError(false);
    listStoreFeatures(database).then(
      (value) => {
        if (request === generation.current) setOverrides(value);
      },
      () => {
        if (request === generation.current) setError(true);
      },
    );
  }, [database]);
  useEffect(() => {
    load();
    return () => {
      generation.current++;
    };
  }, [load]);
  const remember = useCallback((featureId: string, enabled: boolean) => {
    setOverrides((current) => ({ ...current, [featureId]: enabled }));
  }, []);

  if (error) {
    return (
      <>
        <Alert tone="danger" title={messages.features.errors.load} />
        <Button onClick={load}>{messages.users.retry}</Button>
      </>
    );
  }
  if (!overrides) return <p role="status">{messages.features.loading}</p>;
  return (
    <StoreFeaturesValueProvider
      configuration={configuration}
      overrides={overrides}
      onRemember={remember}
    >
      {children}
    </StoreFeaturesValueProvider>
  );
}
