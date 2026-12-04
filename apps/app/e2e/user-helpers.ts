import type { Page } from "@playwright/test";
import { messages } from "../src/i18n";
import { expect } from "./fixtures";

export const testOwnerName = "Dueña de prueba";
export const testOwnerPin = "001234";

export async function setupOwner(page: Page) {
  await page.getByLabel(messages.store.name, { exact: true }).fill("Comercio de prueba");
  await page.getByLabel(messages.users.name, { exact: true }).fill(testOwnerName);
  await page.getByLabel(messages.users.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: messages.users.setup, exact: true }).click();
  await expect(page.getByRole("button", { name: messages.users.switchUser })).toBeVisible();
}

export async function signInOwner(page: Page) {
  await page
    .getByRole("button", { name: `${testOwnerName} · ${messages.users.roles.owner}`, exact: true })
    .click();
  await page.getByLabel(messages.users.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: messages.users.enter, exact: true }).click();
  await expect(page.getByRole("button", { name: messages.users.switchUser })).toBeVisible();
}
