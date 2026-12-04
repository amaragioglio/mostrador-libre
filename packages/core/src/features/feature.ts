import { z } from "zod";
import type { BusinessType } from "../settings/store-configuration";

/*
 * Funciones activables por comercio (ADR 0008). El núcleo define el catálogo y
 * cómo se resuelve; los módulos de rubro suman sus definiciones sin tocar esto.
 */

/** Id con espacio de nombres: `sale.byWeight`, `greengrocer.quickKeys`. */
export const featureIdSchema = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/, "Id de función inválido")
  .max(80);

/** Lo que el dueño eligió para una función. Solo se guarda lo que tocó. */
export const storeFeatureSchema = z.object({
  featureId: featureIdSchema,
  enabled: z.boolean(),
});
export type StoreFeature = z.infer<typeof storeFeatureSchema>;

export interface FeatureDefinition {
  readonly id: string;
  /** Qué hace, para quien lee el código. Lo que ve el usuario va en la traducción. */
  readonly description: string;
  readonly defaultEnabled: boolean;
  /** Valor por defecto distinto según el rubro; si falta el rubro, vale `defaultEnabled`. */
  readonly defaultsByBusinessType?: Readonly<Partial<Record<BusinessType, boolean>>>;
  /** Funciones que tienen que estar prendidas para que esta funcione. */
  readonly requires?: readonly string[];
}

export class FeatureCatalogError extends Error {
  override name = "FeatureCatalogError";
}

export class UnknownFeatureError extends Error {
  override name = "UnknownFeatureError";
  constructor(readonly featureId: string) {
    super(`La función "${featureId}" no está en el catálogo`);
  }
}

export interface FeatureCatalog {
  /** En el orden en que se registraron: el núcleo primero, después los módulos. */
  readonly features: readonly FeatureDefinition[];
  get(id: string): FeatureDefinition;
  has(id: string): boolean;
}

/**
 * Arma el catálogo y lo valida una sola vez, al arrancar: ids únicos y con
 * formato, dependencias que existen y sin ciclos.
 */
export function defineFeatureCatalog(definitions: readonly FeatureDefinition[]): FeatureCatalog {
  const byId = new Map<string, FeatureDefinition>();
  for (const definition of definitions) {
    if (!featureIdSchema.safeParse(definition.id).success) {
      throw new FeatureCatalogError(`Id de función inválido: "${definition.id}"`);
    }
    if (byId.has(definition.id)) {
      throw new FeatureCatalogError(`La función "${definition.id}" está repetida`);
    }
    byId.set(
      definition.id,
      Object.freeze({
        ...definition,
        defaultsByBusinessType: Object.freeze({ ...definition.defaultsByBusinessType }),
        requires: Object.freeze([...(definition.requires ?? [])]),
      }),
    );
  }
  for (const definition of byId.values()) {
    for (const required of definition.requires ?? []) {
      if (!byId.has(required)) {
        throw new FeatureCatalogError(
          `La función "${definition.id}" necesita "${required}", que no existe`,
        );
      }
    }
  }
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (id: string, path: readonly string[]) => {
    if (done.has(id)) return;
    if (visiting.has(id)) {
      throw new FeatureCatalogError(`Dependencia circular: ${[...path, id].join(" → ")}`);
    }
    visiting.add(id);
    for (const required of byId.get(id)?.requires ?? []) visit(required, [...path, id]);
    visiting.delete(id);
    done.add(id);
  };
  for (const id of byId.keys()) visit(id, []);

  const features = Object.freeze([...byId.values()]);
  return Object.freeze({
    features,
    has: (id: string) => byId.has(id),
    get(id: string) {
      const definition = byId.get(id);
      if (!definition) throw new UnknownFeatureError(id);
      return definition;
    },
  });
}

export interface FeatureState {
  readonly id: string;
  /** Lo que eligió el dueño o, si no tocó nada, el valor por defecto de su rubro. */
  readonly selected: boolean;
  /** Si el dueño la cambió (hay una fila guardada). */
  readonly overridden: boolean;
  /** Dependencias apagadas que la bloquean, directas o indirectas. */
  readonly blockedBy: readonly string[];
  /** Prendida de verdad: elegida y con todas sus dependencias prendidas. */
  readonly enabled: boolean;
}

export interface ResolvedFeatures {
  readonly states: readonly FeatureState[];
  /** Lanza `UnknownFeatureError` si el id no existe: un error de tipeo no apaga nada en silencio. */
  isEnabled(id: string): boolean;
  state(id: string): FeatureState;
}

export function defaultFeatureValue(
  definition: FeatureDefinition,
  businessType: BusinessType,
): boolean {
  return definition.defaultsByBusinessType?.[businessType] ?? definition.defaultEnabled;
}

/**
 * Calcula el estado de cada función. Apagar una dependencia no escribe nada en
 * las que dependen de ella: al volver a prenderla, quedan como estaban.
 * Las elecciones guardadas de funciones que ya no están en el catálogo (un
 * módulo que se quitó) se ignoran, pero no se borran.
 */
export function resolveFeatures(
  catalog: FeatureCatalog,
  {
    businessType,
    overrides,
  }: { businessType: BusinessType; overrides: Readonly<Record<string, boolean>> },
): ResolvedFeatures {
  const selected = new Map<string, boolean>();
  for (const definition of catalog.features) {
    const own = Object.hasOwn(overrides, definition.id) ? overrides[definition.id] : undefined;
    selected.set(definition.id, own ?? defaultFeatureValue(definition, businessType));
  }
  const blockers = new Map<string, readonly string[]>();
  const blockedBy = (id: string): readonly string[] => {
    const cached = blockers.get(id);
    if (cached) return cached;
    const result = new Set<string>();
    for (const required of catalog.get(id).requires ?? []) {
      if (!selected.get(required)) result.add(required);
      for (const indirect of blockedBy(required)) result.add(indirect);
    }
    const value = Object.freeze([...result]);
    blockers.set(id, value);
    return value;
  };
  const byId = new Map<string, FeatureState>();
  for (const definition of catalog.features) {
    const own = selected.get(definition.id) ?? false;
    const blocked = blockedBy(definition.id);
    byId.set(
      definition.id,
      Object.freeze({
        id: definition.id,
        selected: own,
        overridden: Object.hasOwn(overrides, definition.id),
        blockedBy: blocked,
        enabled: own && blocked.length === 0,
      }),
    );
  }
  const state = (id: string) => {
    const value = byId.get(id);
    if (!value) throw new UnknownFeatureError(id);
    return value;
  };
  return Object.freeze({
    states: Object.freeze([...byId.values()]),
    state,
    isEnabled: (id: string) => state(id).enabled,
  });
}
