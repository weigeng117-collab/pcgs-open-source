import { expect, test } from "@playwright/test";

test("shows an honest M0 foundation status", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("个人认知图谱");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("个人认知图谱");
  await expect(page.getByTestId("foundation-status")).toContainText("工程基础已就绪");
  await expect(page.getByText("主控与架构", { exact: true })).toBeVisible();
  await expect(page.getByText("人工智能接入", { exact: true })).toBeVisible();
});
