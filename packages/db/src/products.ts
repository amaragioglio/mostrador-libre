import {
  moneySchema,
  type Product,
  type ProductChanges,
  type ProductInput,
  productChangesSchema,
  productInputSchema,
  quantityUnitSchema,
} from "@mostrador-libre/core";
import { and, asc, eq } from "drizzle-orm";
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

/** Crea un producto activo. Valida con `productInputSchema` antes de escribir. */
export async function createProduct(
  db: Database,
  input: ProductInput,
  now: Date = new Date(),
): Promise<Product> {
  const valid = productInputSchema.parse(input);
  const id = uuidv7(now.getTime());
  await db.insert(products).values({
    id,
    name: valid.name,
    barcode: valid.barcode,
    saleUnit: valid.saleUnit,
    priceMinor: valid.price.minor,
    currency: valid.price.currency,
    active: true,
    createdAt: now,
    updatedAt: now,
  });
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
    .orderBy(asc(products.createdAt))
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

/** Cambia solo los campos enviados. Valida con `productChangesSchema`. */
export async function updateProduct(
  db: Database,
  id: string,
  changes: ProductChanges,
  now: Date = new Date(),
): Promise<Product> {
  const valid = productChangesSchema.parse(changes);
  await getExistingProduct(db, id);
  await db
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
    .where(eq(products.id, id));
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
