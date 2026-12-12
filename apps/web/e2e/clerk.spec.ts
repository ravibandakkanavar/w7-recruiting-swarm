import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
// Live check against a Clerk DEVELOPMENT instance. Run: CLERK_LIVE=1 npx playwright test clerk, with the server started with AUTH_MODE= (empty).
test.skip(!process.env.CLERK_LIVE, "needs CLERK_LIVE=1");
const api = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`https://api.clerk.com/v1${p}`, { method, headers: { authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json();
};
const email = `swarm-${Date.now()}+clerk_test@example.com`;
let userId = ""; const orgIds: string[] = [];
test.beforeAll(async () => {
  if (!process.env.CLERK_SECRET_KEY?.startsWith("sk_test_")) throw new Error("development keys only");
  await clerkSetup();
  userId = (await api("POST", "/users", { email_address: [email], first_name: "Swarm", last_name: "Test", skip_password_requirement: true })).id;
});
test.afterAll(async () => {
  for (const o of orgIds) await api("DELETE", `/organizations/${o}`);
  if (userId) await api("DELETE", `/users/${userId}`);
});
const useOrg = async (page: Page, n: number) => {
  await clerk.loaded({ page });
  await page.evaluate((id) => (window as unknown as { Clerk: { setActive(o: object): Promise<void> } }).Clerk.setActive({ organization: id }), orgIds[n]);
};
test("sign in, pick an organisation, upload, get a draft", async ({ page }) => {
  await setupClerkTestingToken({ page });
  await page.goto("/jobs"); await page.waitForURL(/sign-in/);
  expect((await page.request.post("/api/upload")).status()).toBe(401);
  for (const n of ["A", "B"]) orgIds.push((await api("POST", "/organizations", { name: `Swarm test ${n}`, created_by: userId })).id);
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/jobs");
  await useOrg(page, 0);
  await page.goto("/jobs");
  await expect(page.getByText("Swarm test A")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("No jobs yet")).toBeVisible();
  await page.goto("/jobs/new");
  await page.getByLabel("Title").fill("Backend Engineer");
  await page.getByLabel("Responsibilities and requirements").fill("Build and operate backend APIs in Python and PostgreSQL on AWS for a payments platform.");
  await page.getByLabel("Must-have skills").fill("Python, Postgres");
  await page.getByRole("button", { name: "Create job" }).click(); await page.waitForURL(/pipeline/);
  const job = page.url().match(/jobs\/([^/]+)/)![1];
  await page.goto(`/candidates/upload?job=${job}`);
  await page.getByLabel("Resumes").setInputFiles(path.resolve("../../fixtures/resumes/dev/00_backend.pdf"));
  await page.getByRole("button", { name: /^Upload/ }).click();
  await expect(page.getByText("00_backend.pdf: Uploaded")).toBeVisible({ timeout: 20_000 });
  await page.goto(`/jobs/${job}/pipeline`);
  await expect(page.getByTestId("col-draft_ready").getByTestId("card")).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: path.resolve("../../.local/clerk.png") });
  // the other organisation sees nothing
  await useOrg(page, 1);
  expect((await page.goto(`/jobs/${job}/pipeline`))!.status()).toBe(404);
  await useOrg(page, 0);
  page.on("dialog", (d) => d.accept());
  await page.goto(`/jobs/${job}/pipeline`);
  await page.getByTestId("card").getByRole("link").first().click(); await page.waitForURL(/candidates\//);
  await page.getByRole("button", { name: "Delete candidate" }).click(); await page.waitForURL(/\/jobs$/, { timeout: 20_000 });
});
