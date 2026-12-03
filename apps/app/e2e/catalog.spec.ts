import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";
import { setupOwner, signInOwner } from "./user-helpers";

const t = messages.catalog;
const captures = join(import.meta.dirname, "../../../docs/capturas/issue-42");

async function create(page: Page, name: string, unit = "unit", currency = "ARS", barcode = "") {
  await page.getByRole("button", { name: t.create, exact: true }).click();
  await page.getByLabel(t.name, { exact: true }).fill(name);
  await page.getByLabel(t.barcode, { exact: true }).fill(barcode);
  await page.getByLabel(t.saleUnit, { exact: true }).selectOption(unit);
  await page.getByLabel(t.currency, { exact: true }).selectOption(currency);
  await page.getByLabel(t.price, { exact: true }).fill("12,50");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.created);
}

async function capture(page: Page, name: string) {
  if (!process.env.UPDATE_CAPTURES) return;
  mkdirSync(captures, { recursive: true });
  await page.screenshot({ path: join(captures, `${name}.png`), fullPage: true });
}

test("alta, búsqueda, edición y desactivación persisten sin borrar", async ({
  page,
  storage,
}, info) => {
  await page.goto("/");
  await setupOwner(page);
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.empty);
  await create(page, "Arroz", "unit", "ARS", "00123");
  await create(page, "Tomate", "kg", "USD");
  await create(page, "Leche", "l", "VES");
  await capture(page, `01-catalogo-${info.project.name}`);
  await page.getByLabel(t.search, { exact: true }).fill(" ARROZ ");
  await expect(page.getByRole("button", { name: /Arroz.*ARS/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tomate.*USD/ })).toHaveCount(0);
  await page.getByLabel(t.search, { exact: true }).fill("001");
  await page.getByRole("button", { name: /Arroz.*ARS/ }).click();
  await expect(page.getByLabel(t.barcode, { exact: true })).toHaveValue("00123");
  await page.getByLabel(t.name, { exact: true }).fill("Arroz integral");
  await page.getByLabel(t.price, { exact: true }).fill("1.234,50");
  await capture(page, `02-edicion-${info.project.name}`);
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.updated);
  await page.reload();
  await signInOwner(page);
  await page.getByRole("button", { name: /Arroz integral.*ARS/ }).click();
  await expect(page.getByLabel(t.price, { exact: true })).toHaveValue("1.234,50");
  await page.getByRole("button", { name: t.deactivate, exact: true }).click();
  await capture(page, `03-desactivacion-${info.project.name}`);
  await page.getByRole("button", { name: t.keepProduct, exact: true }).click();
  await expect(page.getByRole("button", { name: t.confirmDeactivate })).toHaveCount(0);
  await page.getByRole("button", { name: t.deactivate, exact: true }).click();
  await page.getByRole("button", { name: t.confirmDeactivate, exact: true }).click();
  await expect(
    page.getByTestId("catalog").getByRole("status").filter({ hasText: t.deactivated }),
  ).toBeVisible();
  await page.reload();
  await signInOwner(page);
  await expect(page.getByRole("button", { name: /Arroz integral.*ARS/ })).toHaveCount(0);
  expect(
    storage.sqlite
      .prepare("select name, active, price_minor, barcode from products where barcode = ?")
      .get("00123"),
  ).toMatchObject({ name: "Arroz integral", active: 0, price_minor: 123450, barcode: "00123" });
  expect(storage.sqlite.prepare("select count(*) as total from products").get()?.total).toBe(3);
  await create(page, "Arroz nuevo", "unit", "ARS", "00123");
});

test("validación y código repetido mantienen el formulario para corregir", async ({
  page,
  storage,
}, info) => {
  await page.goto("/");
  await setupOwner(page);
  await create(page, "Arroz", "unit", "ARS", "00123");
  await page.getByRole("button", { name: t.create, exact: true }).click();
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByText(t.errors.name, { exact: true })).toBeVisible();
  await expect(page.getByLabel(t.price, { exact: true })).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel(t.name, { exact: true }).fill("Otro arroz");
  await page.getByLabel(t.price, { exact: true }).fill("-1");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByText(t.errors.price, { exact: true })).toBeVisible();
  await page.getByLabel(t.price, { exact: true }).fill("3,001");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByText(t.errors.price, { exact: true })).toBeVisible();
  await page.getByLabel(t.currency, { exact: true }).selectOption("CLP");
  await page.getByLabel(t.price, { exact: true }).fill("3,50");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByText(t.errors.price, { exact: true })).toBeVisible();
  await page.getByLabel(t.price, { exact: true }).fill("350");
  await page.getByLabel(t.barcode, { exact: true }).fill("00123");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("alert")).toContainText(
    t.errors.duplicateBarcode,
  );
  await expect(page.getByLabel(t.name, { exact: true })).toHaveValue("Otro arroz");
  await capture(page, `04-codigo-repetido-${info.project.name}`);
  expect(storage.sqlite.prepare("select count(*) as total from products").get()?.total).toBe(1);
  await page.getByLabel(t.barcode, { exact: true }).fill("00456");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.created);
  await page.getByRole("button", { name: /Otro arroz.*CLP/ }).click();
  await page.getByLabel(t.barcode, { exact: true }).fill("00123");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("alert")).toContainText(
    t.errors.duplicateBarcode,
  );
  await page.getByRole("button", { name: t.cancel, exact: true }).click();
  expect(
    storage.sqlite.prepare("select barcode from products where name = ?").get("Otro arroz")
      ?.barcode,
  ).toBe("00456");
});

test("reintenta carga y escrituras fallidas, sin perder datos ni duplicar al pulsar dos veces", async ({
  page,
  storage,
}) => {
  storage.failNext = "read";
  await page.goto("/");
  await setupOwner(page);
  await expect(page.getByTestId("catalog").getByRole("alert")).toContainText(t.errors.load);
  storage.failNext = undefined;
  await page.getByRole("button", { name: t.retry }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.empty);
  await page.getByRole("button", { name: t.create, exact: true }).click();
  await page.getByLabel(t.name, { exact: true }).fill("Leche");
  await page.getByLabel(t.price, { exact: true }).fill("0");
  storage.failNext = "write";
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("alert")).toContainText(t.errors.save);
  await expect(page.getByLabel(t.name, { exact: true })).toHaveValue("Leche");
  storage.writeDelay = 300;
  await page
    .getByRole("button", { name: t.save, exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(t.created);
  expect(storage.sqlite.prepare("select count(*) as total from products").get()?.total).toBe(1);
  await page.getByRole("button", { name: /Leche.*ARS/ }).click();
  await page.getByRole("button", { name: t.deactivate, exact: true }).click();
  storage.failNext = "write";
  await page.getByRole("button", { name: t.confirmDeactivate, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("alert")).toContainText(t.errors.deactivate);
  expect(storage.sqlite.prepare("select active from products").get()?.active).toBe(1);
  await page.getByRole("button", { name: t.confirmDeactivate, exact: true }).click();
  await expect(
    page.getByTestId("catalog").getByRole("status").filter({ hasText: t.deactivated }),
  ).toBeVisible();
});

test("cancelar descarta cambios y la búsqueda sin resultados se anuncia", async ({ page }) => {
  await page.goto("/");
  await setupOwner(page);
  await create(page, "Tomate", "kg");
  await page.getByRole("button", { name: /Tomate.*ARS/ }).click();
  await page.getByLabel(t.name, { exact: true }).fill("Cambio sin guardar");
  await page.getByRole("button", { name: t.cancel, exact: true }).click();
  await page.getByRole("button", { name: /Tomate.*ARS/ }).click();
  await expect(page.getByLabel(t.name, { exact: true })).toHaveValue("Tomate");
  await page.getByRole("button", { name: t.cancel, exact: true }).click();
  await page.getByLabel(t.search, { exact: true }).fill("inexistente");
  await expect(page.getByTestId("catalog").getByRole("status").last()).toHaveText(t.noResults);
  await page.getByRole("button", { name: messages.showcase.theme }).click();
  await expect(page.locator(".showcase")).toHaveClass("showcase dark");
});
