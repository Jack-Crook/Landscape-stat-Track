import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../../playwright.config";
import { expect, test, unique, watchErrors } from "./helpers";

test("client analysis fields save, and the area is read from the address", async ({ page }) => {
  const name = unique("Analysis Client");
  await page.goto("/clients/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Address").fill("5 Test St, Robina QLD 4226");
  await page.getByLabel("How did they hear about you?").selectOption("referral");
  await page.getByLabel("Referred by").fill("Jo Bloggs");
  await page.getByLabel("Client type").selectOption("residential");
  await page.getByLabel("Age group").selectOption("60-74");
  await page.getByRole("button", { name: "Add client" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByText("Referral from a client (Jo Bloggs)")).toBeVisible();
  await expect(page.getByText("Robina 4226")).toBeVisible();
  await expect(page.getByText("60–74")).toBeVisible();

  await page.goto(page.url() + "?edit=1");
  await expect(page.getByLabel("How did they hear about you?")).toHaveValue("referral");
  await expect(page.getByLabel("Suburb")).toHaveValue("Robina");
  await page.getByLabel("Postcode").fill("42");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("4-digit postcode")).toBeVisible();
});

test("win chance trains once there are enough decided quotes and scores open ones", async ({ page }) => {
  // Seed 40 decided quotes straight into the test database: referrals mostly win, job-site leads mostly lose.
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const { rows } = await pool.query<{ org_id: string }>("select org_id from users where clerk_id = 'dev-user'");
    const orgId = rows[0].org_id;
    const tag = unique("WinModel");
    const ids: Record<string, string> = {};
    for (const src of ["referral", "job_sites"]) {
      const r = await pool.query<{ id: string }>(
        "insert into clients (org_id, name, lead_source, client_type, suburb) values ($1, $2, $3, 'residential', 'Nerang') returning id",
        [orgId, `${tag} ${src}`, src]
      );
      ids[src] = r.rows[0].id;
    }
    for (let i = 0; i < 40; i++) {
      const src = i % 2 ? "referral" : "job_sites";
      const won = src === "referral" ? i % 10 !== 1 : i % 10 === 0;
      await pool.query(
        "insert into quotes (org_id, client_id, title, category, subtotal, gst_amount, total, status, sent_at) values ($1, $2, $3, 'Paving', 1000, 100, 1100, $4, now() - interval '20 days')",
        [orgId, ids[src], `${tag} quote ${i}`, won ? "accepted" : "declined"]
      );
    }
    await pool.query(
      "insert into quotes (org_id, client_id, title, category, subtotal, gst_amount, total, status, sent_at) values ($1, $2, $3, 'Paving', 1000, 100, 1100, 'sent', now())",
      [orgId, ids.referral, `${tag} open`]
    );
  } finally {
    await pool.end();
  }

  const errors = watchErrors(page);
  await page.goto("/analytics/win-chance");
  await expect(page.getByText("Picks the winner")).toBeVisible();
  await expect(page.getByText("Open quotes, best bets first")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Found you through" })).toBeVisible();

  await page.getByRole("link", { name: /WinModel .* open/ }).first().click();
  await expect(page.getByRole("heading", { name: "Chance of a yes" })).toBeVisible();

  for (const path of ["/analytics/profit", "/analytics/customers", "/analytics/marketing?by=area", "/clients"]) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
  }
  errors.assertClean();
});
