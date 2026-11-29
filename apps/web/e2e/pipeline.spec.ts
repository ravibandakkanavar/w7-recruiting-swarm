import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve("../.."), outbox = path.join(root, ".local/outbox");
const pdf = (f: string) => path.join(root, "fixtures/resumes", f);
const JOB = `Backend Engineer ${Date.now()}`;

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ context, baseURL }) => { await context.addCookies([{ name: "dev_org", value: `e2e_${JOB.split(" ").pop()}`, url: baseURL! }]); });

async function newJob(page: Page, title: string) {
  await page.goto("/jobs/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Responsibilities and requirements").fill("Build and operate backend APIs and services in Python, PostgreSQL and Docker for a payments platform on AWS.");
  await page.getByLabel("Must-have skills").fill("Python, Postgres, Docker");
  await page.getByLabel("Minimum years of experience").fill("2");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/pipeline/);
}
const card = (page: Page, col: string, name: string) => page.getByTestId(`col-${col}`).getByTestId("card").filter({ hasText: name });

test("resume to booked interview", async ({ page, browser }) => {
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Example Co");
  await page.getByLabel("Timezone").fill("Asia/Kolkata");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved")).toBeVisible();

  await newJob(page, JOB);
  const pipeline = page.url();
  await page.goto("/candidates/upload");
  await page.getByLabel("Job").selectOption({ label: JOB });
  await page.getByLabel("Resumes").setInputFiles([pdf("dev/00_backend.pdf"), pdf("dev/04_backend.pdf"), pdf("dev/03_sales.pdf")]);
  await page.getByRole("button", { name: /^Upload/ }).click();
  await expect(page.getByRole("status").locator("li")).toHaveCount(3);
  await page.goto(pipeline);

  // real GLiNER + bge; drafting is triggered by the worker's tick
  const name = "Amara Okafor";
  await expect(page.getByTestId("card").filter({ hasText: /% fit/ })).toHaveCount(3, { timeout: 150_000 });
  await expect(card(page, "draft_ready", name)).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: path.join(root, ".local/pipeline.png") });

  // dragging into a send-only column is refused
  const handle = page.getByRole("button", { name: `Move ${name}` }), target = page.getByTestId("col-contacted");
  await handle.hover(); await page.mouse.down();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 60, { steps: 12 }); await page.mouse.up();
  await expect(page.getByText("Open the email to approve and send it")).toBeVisible();
  await expect(card(page, "draft_ready", name)).toBeVisible();

  await card(page, "draft_ready", name).getByRole("link", { name: "Review email" }).click();
  await page.waitForURL(/outreach/);
  await page.getByLabel("Subject").fill("A backend role at Example Co");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Approve and send" }).click();
  await expect(page.getByText("sent", { exact: true })).toBeVisible();

  const file = readdirSync(outbox).map((f) => path.join(outbox, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const mail = JSON.parse(readFileSync(file, "utf8"));
  expect(mail.subject).toBe("A backend role at Example Co");
  const link = mail.text.match(/\/book\/[\w-]{43}/)[0];

  // candidate, in another timezone, with no session; two tabs race for one link
  const ctx = await browser.newContext({ timezoneId: "America/New_York" }), cand = await ctx.newPage(), second = await ctx.newPage();
  await cand.goto(link); await second.goto(link);
  await expect(cand.getByText("America/New_York")).toBeVisible();
  const n = await cand.getByTestId("slot").count();
  expect(n).toBeGreaterThanOrEqual(3); expect(n).toBeLessThanOrEqual(5);
  await cand.screenshot({ path: path.join(root, ".local/book.png") });
  await cand.getByTestId("slot").first().click();
  await cand.getByRole("button", { name: "Confirm this time" }).click();
  await expect(cand.getByText("You are booked.")).toBeVisible();
  await second.getByTestId("slot").nth(1).click();
  await second.getByRole("button", { name: "Confirm this time" }).click();
  await expect(second.getByText("You are booked.")).toBeVisible(); // refreshed to the one real booking

  await page.goto(pipeline);
  await expect(card(page, "scheduled", name)).toBeVisible();
  await card(page, "scheduled", name).getByRole("link", { name }).click();
  await page.waitForURL(/candidates\//);
  await expect(page.getByText("interview booked by scheduler")).toHaveCount(1); // exactly one, despite the race
  await expect(page.getByText(/^Interview:/).first()).toBeVisible();
  await page.screenshot({ path: path.join(root, ".local/candidate.png"), fullPage: true });

  // rejecting by drag works for an unbooked candidate
  await page.goto(pipeline);
  const other = "Hannah Weiss";
  await page.getByRole("button", { name: `Move ${other}` }).hover(); await page.mouse.down();
  const rej = page.getByTestId("col-rejected");
  const rb = (await rej.boundingBox())!;
  await page.mouse.move(rb.x + 60, rb.y + 60, { steps: 12 }); await page.mouse.up();
  await expect(card(page, "rejected", other)).toBeVisible();
});

test("another organisation cannot see anything", async ({ page, request, context }) => {
  await page.goto("/jobs");
  const href = await page.getByRole("link", { name: new RegExp(JOB) }).getAttribute("href");
  await page.goto(href!);
  const cHref = await page.getByTestId("card").first().getByRole("link").first().getAttribute("href");
  await context.addCookies([{ name: "dev_org", value: "other_org", url: new URL("/", page.url()).href }]);
  expect((await page.goto(href!))!.status()).toBe(404);
  expect((await page.goto(cHref!))!.status()).toBe(404);
  expect((await page.request.get(`/api/resume/${cHref!.split("/").pop()}`)).status()).toBe(404);
  await page.goto("/jobs"); await expect(page.getByText("No jobs yet")).toBeVisible();
  expect((await request.post("/api/internal/tick")).status()).toBe(401);
  expect((await request.post("/api/webhooks/brevo", { data: {} })).status()).toBe(401);
  await page.goto("/book/" + "a".repeat(43)); await expect(page.getByText("no longer active")).toBeVisible();
});

test("bad uploads fail clearly", async ({ page }) => {
  await newJob(page, `${JOB} b`);
  const job = page.url().match(/jobs\/([^/]+)/)![1];
  const up = (buffer: Buffer) => page.request.post("/api/upload", { multipart: { job_id: job, file: { name: "x.pdf", mimeType: "application/pdf", buffer } } });
  expect((await up(Buffer.from("hello"))).status()).toBe(415);
  expect((await up(Buffer.from("%PDF-1.4 broken " + Date.now()))).status()).toBe(200);
  await expect(page.getByText("Could not open PDF")).toBeVisible({ timeout: 60_000 });
});

test("deleting a candidate removes the file and is blocked while an interview is booked", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/jobs"); await page.getByRole("link", { name: new RegExp(`${JOB}(?! b)`) }).last().click(); await page.waitForURL(/pipeline/);
  const pipeline = page.url();
  await page.getByTestId("card").filter({ hasText: "Amara Okafor" }).getByRole("link", { name: "Amara Okafor" }).click(); await page.waitForURL(/candidates\//);
  await page.getByRole("button", { name: "Delete candidate" }).click();
  await expect(page.getByText("Cancel the upcoming interview first")).toBeVisible();
  await page.goto(pipeline);
  await page.getByTestId("card").filter({ hasText: "Mateo Alvarez" }).getByRole("link", { name: "Mateo Alvarez" }).click(); await page.waitForURL(/candidates\//);
  const id = page.url().split("/").pop();
  expect((await page.request.get(`/api/resume/${id}`)).status()).toBe(200);
  const store = path.join(root, ".local/storage", `e2e_${JOB.split(" ").pop()}`), before = readdirSync(store).length;
  await page.getByRole("button", { name: "Delete candidate" }).click(); await page.waitForURL(/\/jobs$/);
  expect(readdirSync(store).length).toBe(before - 1);
  expect((await page.goto(`/candidates/${id}`))!.status()).toBe(404);
});
