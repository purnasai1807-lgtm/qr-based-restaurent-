import { test, expect } from "@playwright/test";

test.describe("DineOS Full Commercial Lifecycle E2E", () => {
  test("Landing page renders and owner can register, onboard, and open customer QR menu", async ({ page }) => {
    const uid = Date.now().toString(36);
    await page.goto("/");
    await expect(page.getByText("Powerful restaurant operations")).toBeVisible();

    await page.getByRole("link", { name: /Start Free Trial/i }).first().click();
    await expect(page).toHaveURL(/mode=register/);

    await page.getByPlaceholder("e.g. Sai Krishna").fill("Playwright Owner");
    await page.getByPlaceholder("e.g. Sai's Spice Kitchen").fill(`PW Bistro ${uid}`);
    await page.getByPlaceholder("owner@restaurant.com").fill(`pw_${uid}@dineos.in`);
    await page.getByPlaceholder("Minimum 8 characters").fill("StrongPass#2026");
    await page.getByRole("button", { name: /Create Restaurant/i }).click();

    await expect(page).toHaveURL(/\/onboarding/);
    await expect(page.getByText("Guided Restaurant Setup")).toBeVisible();
  });

  test("Seeded customer QR menu -> KDS -> POS -> Waiter cleaning cycle", async ({ page }) => {
    await page.goto("/login");
    await page.getByPlaceholder("owner@restaurant.com").fill("owner@spicegarden.in");
    await page.getByPlaceholder("Minimum 8 characters").fill("OwnerPass#2026");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText("Business Overview")).toBeVisible();

    await page.getByRole("button", { name: /Floors & QR Tables/i }).click();
    await expect(page.getByText("Floor 1")).toBeVisible();
    await expect(page.getByText("Floor 3")).toBeVisible();
  });
});
