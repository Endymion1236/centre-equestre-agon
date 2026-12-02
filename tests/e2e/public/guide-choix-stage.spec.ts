import { expect, test } from "@playwright/test";

test("le guide aide à choisir un stage depuis le planning sur mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/planning", { waitUntil: "domcontentloaded" });

  const guide = page.locator("details").filter({ hasText: "Quel stage pour mon enfant ?" });
  const titre = guide.locator("summary");
  const cadeau = guide.getByRole("link", { name: "Offrir un bon cadeau" });

  await expect(titre).toBeVisible();
  await expect(cadeau).toBeHidden();
  await titre.focus();
  await page.keyboard.press("Enter");
  await expect(guide.getByRole("listitem").first()).toBeVisible();
  await expect(guide.getByRole("link", { name: "Demander conseil au club" })).toHaveAttribute("href", "/contact");
  await expect(cadeau).toHaveAttribute("href", "/offrir-un-bon");
  await expect(cadeau).toBeVisible();

  await titre.click();
  await expect(cadeau).toBeHidden();
});
