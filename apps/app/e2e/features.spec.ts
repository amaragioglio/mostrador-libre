import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { FEATURES } from "@mostrador-libre/core";
import type { Page, TestInfo } from "@playwright/test";
import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";
import { setupOwner, signInOwner } from "./user-helpers";

const t = messages.features;
const name = (featureId: string) => t.items[featureId]?.name ?? featureId;

async function capture(page: Page, info: TestInfo, file: string) {
  if (!process.env.UPDATE_CAPTURES && !process.env.UPDATE_FEATURE_CAPTURES) return;
  const directory = join(import.meta.dirname, "../../../docs/capturas/issue-73");
  mkdirSync(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, `${file}-${info.project.name}.png`),
    fullPage: true,
  });
}

test("el dueño apaga la venta por peso: se oculta sin perder datos y sobrevive al reinicio", async ({
  page,
  storage,
}, info) => {
  await page.goto("/");
  await setupOwner(page);

  // Un producto por kilo antes de apagar la función.
  await page.getByRole("button", { name: messages.catalog.create, exact: true }).click();
  await page.getByLabel(messages.catalog.name, { exact: true }).fill("Tomate");
  await page.getByLabel(messages.catalog.saleUnit, { exact: true }).selectOption("kg");
  await page.getByLabel(messages.catalog.price, { exact: true }).fill("2500");
  await page.getByRole("button", { name: messages.catalog.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(
    messages.catalog.created,
  );

  await page.getByRole("button", { name: t.settings, exact: true }).click();
  await expect(page.getByRole("heading", { name: t.title })).toBeVisible();
  const weight = page.getByRole("switch", { name: name(FEATURES.saleByWeight) });
  const scale = page.getByRole("switch", { name: name(FEATURES.scaleBarcodes) });
  await expect(weight).toBeChecked();
  await expect(scale).not.toBeChecked();

  // Verdulería: los códigos de balanza vienen prendidos por el rubro.
  await page.getByLabel(t.businessType, { exact: true }).selectOption("greengrocer");
  await expect(page.getByRole("status").filter({ hasText: t.saved })).toBeVisible();
  await expect(scale).toBeChecked();
  await capture(page, info, "01-ajustes");

  await weight.click();
  await expect(weight).not.toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: t.saved })).toBeVisible();
  await expect(scale).toBeDisabled();
  await expect(scale).not.toBeChecked();
  await expect(
    page.getByText(t.requires.replace("{features}", name(FEATURES.saleByWeight))),
  ).toBeVisible();
  await capture(page, info, "02-peso-apagado");

  // Solo se guardó lo que el dueño tocó; el producto por kilo sigue intacto.
  expect(storage.sqlite.prepare("SELECT feature_id, enabled FROM store_features").all()).toEqual([
    { feature_id: FEATURES.saleByWeight, enabled: 0 },
  ]);
  expect(storage.sqlite.prepare("SELECT business_type FROM store_configuration").get()).toEqual({
    business_type: "greengrocer",
  });
  expect(storage.sqlite.prepare("SELECT name, sale_unit, active FROM products").all()).toEqual([
    { name: "Tomate", sale_unit: "kg", active: 1 },
  ]);

  await page.getByRole("button", { name: messages.catalog.title, exact: true }).click();
  await page.getByRole("button", { name: messages.catalog.create, exact: true }).click();
  const unit = page.getByLabel(messages.catalog.saleUnit, { exact: true });
  await expect(unit.locator("option")).toHaveCount(1);
  await expect(unit).toHaveValue("unit");

  await page.reload();
  await signInOwner(page);
  await page.getByRole("button", { name: t.settings, exact: true }).click();
  await expect(weight).not.toBeChecked();
  await expect(page.getByLabel(t.businessType, { exact: true })).toHaveValue("greengrocer");

  // Al volver a prenderla, los códigos de balanza vuelven como estaban.
  await weight.click();
  await expect(weight).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: t.saved })).toBeVisible();
  await expect(scale).toBeEnabled();
  await expect(scale).toBeChecked();
});

test("el cajero no ve Ajustes", async ({ page }) => {
  await page.goto("/");
  await setupOwner(page);
  await page.getByRole("button", { name: messages.users.manage, exact: true }).click();
  await page.getByLabel(messages.users.name, { exact: true }).fill("Ana");
  await page.getByLabel(messages.users.pin, { exact: true }).fill("0456");
  await page.getByRole("button", { name: messages.users.create, exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ana");
  await page.getByRole("button", { name: messages.users.switchUser }).click();
  await page.getByRole("button", { name: "Ana · Cajero", exact: true }).click();
  await page.getByLabel(messages.users.pin, { exact: true }).fill("0456");
  await page.getByRole("button", { name: messages.users.enter, exact: true }).click();
  await expect(page.getByText(messages.users.readOnlyCatalog, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: t.settings, exact: true })).toHaveCount(0);
});
