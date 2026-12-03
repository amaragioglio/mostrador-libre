import {
  moneySchema,
  type Product,
  type ProductChanges,
  type ProductInput,
  productChangesSchema,
  productInputSchema,
  quantityUnitSchema,
} from "@mostrador-libre/core";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { products } from "./schema";

type ProductRow = typeof products.$inferSelect;

export class ProductNotFoundError extends Error {
  override name = "ProductNotFoundError";
  constructor(readonly productId: string) {
    super(`No existe el producto ${productId}`);
  }
}

/** Otro producto activo ya usa ese código de barras (índice único parcial). */
export class DuplicateBarcodeError extends Error {
  override name = "DuplicateBarcodeError";
  constructor(
    readonly barcode: string,
    /** El producto activo que ya tiene el código, si se pudo saber cuál es. */
    readonly existingProductId?: string,
  ) {
    super(`Ya hay un producto activo con el código de barras ${barcode}`);
  }
}

/** Así informa SQLite un choque con `products_active_barcode_unique` (por columnas, no por nombre). */
const BARCODE_CONFLICT = "UNIQUE constraint failed: products.barcode";

/** Drizzle envuelve el error del driver; el plugin de Tauri lo entrega como texto. */
function isBarcodeConflict(error: unknown): boolean {
  for (let current = error; current !== undefined && current !== null; ) {
    const message = current instanceof Error ? current.message : String(current);
    if (message.includes(BARCODE_CONFLICT)) return true;
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

/**
 * Revisa antes de escribir para dar un error con el producto que ya tiene el código.
 * Si igual choca (otra escritura en el medio), el índice lo frena y se traduce al mismo error.
 */
async function assertBarcodeAvailable(
  db: Database,
  barcode: string | null,
  exceptId?: string,
): Promise<void> {
  if (barcode === null) return;
  const owner = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.barcode, barcode),
        eq(products.active, true),
        exceptId === undefined ? undefined : ne(products.id, exceptId),
      ),
    )
    .get();
  if (owner) throw new DuplicateBarcodeError(barcode, owner.id);
}

async function writeWithBarcode(barcode: string | null, write: () => Promise<unknown>) {
  try {
    await write();
  } catch (error) {
    if (barcode !== null && isBarcodeConflict(error)) throw new DuplicateBarcodeError(barcode);
    throw error;
  }
}

/** Lo que sale de la base también se valida con los esquemas de `core` (ADR 0003). */
function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode,
    saleUnit: quantityUnitSchema.parse(row.saleUnit),
    price: moneySchema.parse({ minor: row.priceMinor, currency: row.currency }),
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getProduct(db: Database, id: string): Promise<Product | undefined> {
  const row = await db.select().from(products).where(eq(products.id, id)).get();
  return row && toProduct(row);
}

async function getExistingProduct(db: Database, id: string): Promise<Product> {
  const product = await getProduct(db, id);
  if (!product) throw new ProductNotFoundError(id);
  return product;
}

/**
 * Crea un producto activo. Valida con `productInputSchema` antes de escribir.
 * Lanza `DuplicateBarcodeError` si otro producto activo ya tiene ese código.
 */
export async function createProduct(
  db: Database,
  input: ProductInput,
  now: Date = new Date(),
): Promise<Product> {
  const valid = productInputSchema.parse(input);
  const id = uuidv7(now.getTime());
  await assertBarcodeAvailable(db, valid.barcode);
  await writeWithBarcode(valid.barcode, () =>
    db.insert(products).values({
      id,
      name: valid.name,
      barcode: valid.barcode,
      saleUnit: valid.saleUnit,
      priceMinor: valid.price.minor,
      currency: valid.price.currency,
      active: true,
      createdAt: now,
      updatedAt: now,
    }),
  );
  return getExistingProduct(db, id);
}

/** Producto activo con ese código de barras, para la venta con lector. */
export async function findActiveProductByBarcode(
  db: Database,
  barcode: string,
): Promise<Product | undefined> {
  const row = await db
    .select()
    .from(products)
    .where(and(eq(products.barcode, barcode.trim()), eq(products.active, true)))
    .get();
  return row && toProduct(row);
}

/** Productos activos ordenados por nombre. */
export async function listActiveProducts(db: Database): Promise<Product[]> {
  const rows = await db
    .select()
    .from(products)
    .where(eq(products.active, true))
    .orderBy(asc(products.name), asc(products.id));
  return rows.map(toProduct);
}

/**
 * Cambia solo los campos enviados. Valida con `productChangesSchema`.
 * Lanza `DuplicateBarcodeError` si el producto es activo y otro activo ya tiene el código nuevo.
 */
export async function updateProduct(
  db: Database,
  id: string,
  changes: ProductChanges,
  now: Date = new Date(),
): Promise<Product> {
  const valid = productChangesSchema.parse(changes);
  const current = await getExistingProduct(db, id);
  const barcode = valid.barcode !== undefined && current.active ? valid.barcode : null;
  await assertBarcodeAvailable(db, barcode, id);
  await writeWithBarcode(barcode, () =>
    db
      .update(products)
      .set({
        ...(valid.name !== undefined && { name: valid.name }),
        ...(valid.barcode !== undefined && { barcode: valid.barcode }),
        ...(valid.saleUnit !== undefined && { saleUnit: valid.saleUnit }),
        ...(valid.price !== undefined && {
          priceMinor: valid.price.minor,
          currency: valid.price.currency,
        }),
        updatedAt: now,
      })
      .where(eq(products.id, id)),
  );
  return getExistingProduct(db, id);
}

/** Los productos no se borran (AGENTS.md, regla 6): se desactivan. */
export async function deactivateProduct(
  db: Database,
  id: string,
  now: Date = new Date(),
): Promise<Product> {
  await getExistingProduct(db, id);
  await db.update(products).set({ active: false, updatedAt: now }).where(eq(products.id, id));
  return getExistingProduct(db, id);
}

/** Por qué se saltó una fila al importar el catálogo. */
export interface SkippedImport {
  input: ProductInput;
  reason: "duplicate_barcode" | "error";
}

export interface ImportProductsResult {
  imported: Product[];
  skipped: SkippedImport[];
}

/**
 * Importa de a una las filas ya validadas (vienen de `parseCatalogImport` de
 * `core`). Las que chocan con un código de barras activo o fallan se saltean y
 * se informan; las demás se guardan.
 */
export async function importProducts(
  db: Database,
  inputs: readonly ProductInput[],
  now: Date = new Date(),
): Promise<ImportProductsResult> {
  const imported: Product[] = [];
  const skipped: SkippedImport[] = [];
  for (const input of inputs) {
    try {
      imported.push(await createProduct(db, input, now));
    } catch (error) {
      skipped.push({
        input,
        reason: error instanceof DuplicateBarcodeError ? "duplicate_barcode" : "error",
      });
    }
  }
  return { imported, skipped };
}
