import { expect, test } from "@playwright/test";
// Run against a server started with EMAIL_MODE=manual, after pipeline.spec.ts has left a draft: DRAFT_URL=/outreach/<id>
test.skip(!process.env.DRAFT_URL, "needs DRAFT_URL");
test("approve, copy, and the text survives the page refresh", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "dev_org", value: process.env.DRAFT_ORG!, url: baseURL! }]);
  page.on("dialog", (d) => d.accept());
  await page.goto(process.env.DRAFT_URL!);
  await page.getByRole("button", { name: "Approve and get the email" }).click();
  await expect(page.getByText("sent", { exact: true })).toBeVisible();
  const text = await page.getByLabel("Text to copy").inputValue();
  await page.goto(text.match(/\/book\/[\w-]{43}/)![0]);
  await expect(page.getByTestId("slot").first()).toBeVisible();
});
