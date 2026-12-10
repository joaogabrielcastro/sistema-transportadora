import { test, expect } from "./helpers/auth.js";

test.describe("Smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/caminhoes**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: {
            currentPage: 1,
            totalPages: 1,
            totalItems: 0,
            itemsPerPage: 10,
          },
        }),
      });
    });

    await page.route("**/api/reports/overview**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: {} }),
      });
    });

    await page.route("**/api/reports/cost-per-km-trend**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { months: [] } }),
      });
    });

    await page.route(
      (url) =>
        url.pathname.includes("/api/reports/cost-per-km") &&
        !url.pathname.includes("trend"),
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: { items: [], entries: [], stats: {} },
          }),
        });
      },
    );

    await page.route("**/api/ops/alerts**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { counts: { total: 0, critical: 0, high: 0, medium: 0 }, alerts: [] },
        }),
      });
    });
  });

  test("home carrega com branding ATrack", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    await expect(
      page.getByRole("navigation", { name: "Menu principal" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /E2E/ })).toBeVisible();
    // A barra do topo saiu no computador; a busca rápida segue no atalho Ctrl+K.
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("navega para ordem de coleta", async ({ page }) => {
    await page.goto("/ordem-coleta");
    await expect(
      page.getByRole("heading", { name: /ordens de coleta e autorizações/i }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
