import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../../playwright.config";
import { expect, test, unique, watchErrors } from "./helpers";

test("the price guide prices new work from past quotes and fills the lines", async ({ page }) => {
  const category = unique("Stone walls");
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const { rows } = await pool.query<{ org_id: string }>("select org_id from users where clerk_id = 'dev-user'");
    for (let i = 0; i < 12; i++) {
      const size = 6 + i * 2;
      await pool.query(
        "insert into quotes (org_id, title, category, subtotal, gst_amount, total, status, sent_at, work_size, work_unit, material) values ($1, $2, $3, $4, 0, $4, $5, now() - interval '30 days', $6, 'm', 'Basalt')",
        [rows[0].org_id, `Past wall ${i}`, category, size * 100, i % 3 ? "accepted" : "declined", size]
      );
    }
  } finally {
    await pool.end();
  }

  const errors = watchErrors(page);
  await page.goto("/quotes/new");
  await page.getByLabel("Title").fill("Side wall");
  await page.getByLabel("Category").fill(category);
  await page.getByLabel("Size").fill("20");
  await page.getByLabel("Measured in").selectOption("m");
  await page.getByLabel("Main material").fill("basalt");

  const guide = page.getByTestId("price-guide");
  await expect(guide.getByTestId("usual-price")).toHaveText(/^\$(1,9\d0|2,0\d0)$/);
  await expect(guide.getByText("Past wall 7")).toBeVisible();
  await guide.getByRole("button", { name: /^Use / }).click();
  await expect(page.getByLabel("Line 1 description")).toHaveValue(`${category}, 20 metres`);
  await expect(guide.getByText("right on your usual price")).toBeVisible();

  await page.getByLabel("Line 1 unit price").fill("4000");
  await expect(guide.getByText(/over your usual price\./)).toBeVisible();

  // Removing a line counts straight away.
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Line 2 description").fill("Extra");
  await page.getByLabel("Line 2 unit price").fill("1,000");
  await page.getByRole("button", { name: "Remove line 1" }).click();
  await expect(page.getByTestId("line-items-total")).toHaveText("$1,100.00");
  await expect(guide.getByText(/under your usual price\./)).toBeVisible();

  await page.getByRole("button", { name: "Create quote" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Side wall");
  await expect(page.getByRole("heading", { name: "Price guide" })).toBeVisible();
  await expect(page.getByText("20 metres", { exact: true })).toBeVisible();

  // The work is kept through an edit and a copy.
  await page.getByRole("button", { name: "Duplicate as a new quote" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Side wall (copy)");
  await expect(page.getByLabel("Size")).toHaveValue("20");
  await expect(page.getByLabel("Main material")).toHaveValue("basalt");

  await page.goto("/analytics/pricing");
  await expect(page.getByText("Usually within").first()).toBeVisible();
  await expect(page.getByRole("cell", { name: category })).toBeVisible();
  errors.assertClean();
});

test("skipping ahead on a job still records when it was finished", async ({ page }) => {
  await page.goto("/jobs/new");
  await page.getByLabel(/^(Job )?name/i).first().fill(unique("Skip ahead"));
  await page.getByLabel(/price/i).first().fill("550");
  await page.getByRole("button", { name: /create job|add job|save job/i }).click();
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
  const completed = page.locator("dl").getByText("Completed", { exact: true }).locator("xpath=following-sibling::div");
  await expect(completed).toHaveText("—");
  await page.getByRole("list", { name: "Job status" }).getByRole("button", { name: "Invoiced" }).click();
  await expect(completed).not.toHaveText("—");
  await page.getByRole("list", { name: "Job status" }).getByRole("button", { name: "In progress" }).click();
  await expect(completed).toHaveText("—");
});

test("after a deposit, invoicing the job bills the balance", async ({ page }) => {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  let id = "";
  try {
    const { rows } = await pool.query<{ org_id: string }>("select org_id from users where clerk_id = 'dev-user'");
    const org = rows[0].org_id;
    const job = await pool.query<{ id: string }>("insert into jobs (org_id, name, quoted_price, status) values ($1, $2, 11000, 'in_progress') returning id", [org, unique("Deposit")]);
    id = job.rows[0].id;
    await pool.query(
      "insert into invoices (org_id, job_id, number, status, issue_date, paid_at, line_items, subtotal, gst_amount, total, amount_paid, created_at) values ($1, $2, $3, 'paid', now(), now(), '[]', 2000, 200, 2200, 2200, now() - interval '2 days')",
      [org, id, unique("DEP")]
    );
  } finally {
    await pool.end();
  }
  await page.goto(`/jobs/${id}`);
  const steps = page.getByRole("list", { name: "Job status" });
  const price = page.locator("dl").getByText(/^Price/).locator("xpath=following-sibling::div");
  await steps.getByRole("button", { name: "Completed" }).click();
  await expect(steps.getByRole("button", { name: "Completed" })).toBeDisabled();
  await expect(price).toHaveText("$11,000.00");
  await steps.getByRole("button", { name: "Invoiced" }).click();
  await expect(page.getByText("$8,800.00")).toBeVisible();
  await expect(price).toHaveText("$11,000.00");
});

test("the price check refuses nonsense", async ({ page }) => {
  for (const data of [{}, { category: "x", size: -1 }, "text"]) {
    expect((await page.request.post("/api/quotes/price-check", { data })).status()).toBe(400);
  }
});

test("a made-up id is a 404, not a crash", async ({ page }) => {
  for (const path of ["/jobs/abc", "/quotes/abc", "/clients/abc", "/invoices/abc", "/receipts/abc"]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
});

test("a new client goes back to the form it came from, never to another site", async ({ page }) => {
  await page.goto("/clients/new?returnTo=//evil.example");
  await page.getByLabel("Name").fill(unique("Return"));
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/clients\/[0-9a-f-]{36}$/);

  const name = unique("Picked");
  await page.goto("/clients/new?returnTo=/quotes/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page).toHaveURL(/\/quotes\/new\?clientId=/);
  await expect(page.getByLabel("Client").locator("option:checked")).toHaveText(name);
});
